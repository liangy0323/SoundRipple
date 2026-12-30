import type { SilkWaveMode } from '@/types';
import { fragmentSource, vertexSource } from './silk-shaders';

const columns = 96;
const rows = 128;

/** 保留参考组件的平面投影与掠射高光。顶点在 GPU 按行生成，无需上传静态网格。 */
const createSurface = (canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: false, powerPreference: 'low-power' });
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;

  const attach = (type: number, source: string): void => {
    const shader = gl.createShader(type);
    if (!shader) return;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  };

  attach(gl.VERTEX_SHADER, vertexSource);
  attach(gl.FRAGMENT_SHADER, fragmentSource);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('录音波面初始化失败，改用电平条', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return;
  }

  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform2f(gl.getUniformLocation(program, 'grid'), columns, rows);
  const phase = gl.getUniformLocation(program, 'phase');
  const amplitude = gl.getUniformLocation(program, 'amplitude');
  const complexity = gl.getUniformLocation(program, 'complexity');

  const setColor = (name: string, hex: string): void => {
    const value = Number.parseInt(hex.trim().slice(1), 16);
    gl.uniform3f(
      gl.getUniformLocation(program, name),
      (value >> 16) / 255,
      ((value >> 8) & 255) / 255,
      (value & 255) / 255
    );
  };

  return {
    palette(style: CSSStyleDeclaration): void {
      setColor('primary', style.getPropertyValue('--color-primary'));
      setColor('accent', style.getPropertyValue('--recording-wave-accent'));
    },

    renderAt(seconds: number, height: number, detail: number): void {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(phase, 20 + seconds * 0.3);
      gl.uniform1f(amplitude, height);
      gl.uniform1f(complexity, detail);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (columns + 1) * 2, rows);
    },

    dispose(): void {
      gl.useProgram(null);
      gl.deleteProgram(program);
    },
  };
};

/** 实时预览只消费录音器已有的峰值。切换主题不重建波面，也不重新申请麦克风。 */
export class SilkWaveRenderer {
  private surface: ReturnType<typeof createSurface>;
  private readonly resize = new ResizeObserver(() => this.sync());
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private mode: SilkWaveMode = 'idle';
  private peak = 0;
  private frame = 0;
  private previous = 0;
  private elapsed = 0;
  private height = 18;
  private detail = 6;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.restore();
    this.resize.observe(canvas);
    this.reduced.addEventListener('change', this.sync);
    document.addEventListener('visibilitychange', this.sync);
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.restore);
  }

  setMode(mode: SilkWaveMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.peak = 0;
    this.sync();
  }

  setPeak(peak: number): void {
    if (this.mode !== 'recording') return;
    this.peak = peak;
    if (!this.surface || this.reduced.matches) this.sync();
  }

  syncPalette(): void {
    this.surface?.palette(getComputedStyle(this.canvas));
    this.sync();
  }

  private readonly lost = (event: Event): void => {
    event.preventDefault();
    this.surface = undefined;
    this.sync();
  };

  private readonly restore = (): void => {
    this.surface = createSurface(this.canvas);
    this.syncPalette();
  };

  private readonly sync = (): void => {
    cancelAnimationFrame(this.frame);
    if (document.hidden) return;
    const canvas = this.canvas;
    if (!this.surface) {
      canvas.dataset.meter = '';
      canvas.style.setProperty('--level', 12 + Math.min(this.peak * 4, 1) * 88 + '%');
      return;
    }
    delete canvas.dataset.meter;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const width = Math.round(canvas.clientWidth * dpr);
    const height = Math.round(canvas.clientHeight * dpr);
    if (!width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    this.previous = 0;
    this.frame = requestAnimationFrame(this.tick);
  };

  private readonly tick = (now: number): void => {
    if (!this.surface) return;
    const animate = !this.reduced.matches && (this.mode === 'idle' || this.mode === 'recording');
    if (animate) this.frame = requestAnimationFrame(this.tick);
    const interval = 1000 / (this.mode === 'recording' ? 60 : 30);
    if (this.previous && now - this.previous < interval - 1) return;
    const dt = this.previous ? Math.min(0.1, (now - this.previous) / 1000) : 0;
    const active = this.mode === 'idle' || this.peak > 0.04;
    const height = this.mode === 'silent' ? 0 : active ? 18 : this.mode === 'ready' ? 5 : Math.min(5, this.peak * 125);
    const detail = active ? 6 : 4;
    const blend = animate ? 1 - Math.pow(0.9, dt * 60) : 1;
    this.height += (height - this.height) * blend;
    this.detail += (detail - this.detail) * blend;
    this.elapsed += dt;
    this.previous = now;
    this.surface.renderAt(this.elapsed, this.height, this.detail);
  };

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.reduced.removeEventListener('change', this.sync);
    document.removeEventListener('visibilitychange', this.sync);
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.restore);
    this.surface?.dispose();
    this.surface = undefined;
  }
}
