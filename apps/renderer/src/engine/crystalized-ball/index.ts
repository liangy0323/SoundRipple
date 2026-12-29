import { fragmentSource, vertexSource } from './shaders';

/**
 * 依次绘制声波光场与上升粒子。暂停时保留完整静帧，不运行逐帧回调。
 */
export const mountCrystalizedBall = (
  canvas: HTMLCanvasElement,
  animated = true
): { setAnimated: (value: boolean) => void; dispose: () => void } => {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) throw new Error('设备不支持 WebGL 2');

  const program = gl.createProgram();
  const release = (): void => {
    gl.useProgram(null);
    gl.deleteProgram(program);
    if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  };

  try {
    if (!program) throw new Error('无法创建声波球动画');

    const attach = (type: number, source: string): void => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('无法创建声波球着色器');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    };

    attach(gl.VERTEX_SHADER, vertexSource);
    attach(gl.FRAGMENT_SHADER, fragmentSource);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || '声波球着色器编译失败');
    }

    gl.useProgram(program);
    const time = gl.getUniformLocation(program, 'uTime');
    const resolution = gl.getUniformLocation(program, 'uResolution');
    const detail = gl.getUniformLocation(program, 'uCompact');
    const light = gl.getUniformLocation(program, 'uLight');
    const primary = gl.getUniformLocation(program, 'uPrimary');
    const dust = gl.getUniformLocation(program, 'uDust');
    const reveal = gl.getUniformLocation(program, 'uReveal');
    const pointer = gl.getUniformLocation(program, 'uPointer');
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let compact = false;
    let frameTime = 0;
    let visible = false;
    let raf = 0;
    let previous = 0;
    let elapsed = 0;
    let kick = -1;
    let x = 0;
    let y = 0;
    let hovered = false;

    const handlePointer = (event: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      const radius = 0.405 * Math.min(rect.width, rect.height);
      if (!radius) return;
      x = (event.clientX - rect.left - rect.width / 2) / radius;
      y = (rect.top + rect.height / 2 - event.clientY) / radius - 0.04;
      hovered = Math.hypot(x, y) < 1.15;
      if (hovered && event.type === 'pointerdown') kick = elapsed;
    };

    const handleLeave = (): void => {
      hovered = false;
      kick = -1;
    };

    const renderAt = (timeSec: number): void => {
      const moving = animated && !motion.matches;
      const intro = compact || !moving ? 1 : Math.min(1, timeSec / 0.85);
      gl.uniform1f(time, timeSec);
      gl.uniform1f(reveal, 1 - (1 - intro) ** 3);
      gl.uniform4f(pointer, x, y, moving && hovered ? 0.7 : 0, moving ? Math.max(0, 1 - (timeSec - kick) * 1.8) : 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1i(dust, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.uniform1i(dust, 1);
      gl.drawArrays(gl.POINTS, 0, compact ? 1200 : 15000);
    };

    const tick = (now: number): void => {
      if (!previous) previous = now;
      if (now - previous >= frameTime - 1) {
        elapsed += Math.min(100, now - previous) / 1000;
        previous = now;
        renderAt(elapsed);
      }
      raf = requestAnimationFrame(tick);
    };

    // 布局、主题、可见性变化才重新同步尺寸和颜色。
    const sync = (): void => {
      cancelAnimationFrame(raf);
      const { clientWidth: width, clientHeight: height } = canvas;
      if (!visible || document.hidden || !width || !height) return;

      compact = Math.min(width, height) <= 72;
      const dpr = compact ? 2 : Math.min(2, Math.max(1.5, window.devicePixelRatio));
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(resolution, w, h);
      gl.uniform1i(detail, Number(compact));
      gl.uniform1f(light, document.documentElement.dataset.theme === 'light' ? 1 : 0);
      const rgb = getComputedStyle(canvas).color.match(/\d+/g);
      if (rgb && rgb.length >= 3)
        gl.uniform3f(primary, Number(rgb[0]) / 255, Number(rgb[1]) / 255, Number(rgb[2]) / 255);
      if (motion.matches || !animated) elapsed = Math.max(elapsed, 0.85);
      renderAt(elapsed);

      if (motion.matches || !animated) return;
      frameTime = 1000 / (compact ? 20 : 30);
      previous = 0;
      raf = requestAnimationFrame(tick);
    };

    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    const observer = new ResizeObserver(sync);
    const theme = new MutationObserver(sync);
    viewport.observe(canvas);
    observer.observe(canvas);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    canvas.addEventListener('pointermove', handlePointer);
    canvas.addEventListener('pointerdown', handlePointer);
    canvas.addEventListener('pointerleave', handleLeave);
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);

    return {
      setAnimated(value: boolean) {
        animated = value;
        sync();
      },
      dispose() {
        visible = false;
        cancelAnimationFrame(raf);
        viewport.disconnect();
        observer.disconnect();
        theme.disconnect();
        canvas.removeEventListener('pointermove', handlePointer);
        canvas.removeEventListener('pointerdown', handlePointer);
        canvas.removeEventListener('pointerleave', handleLeave);
        motion.removeEventListener('change', sync);
        document.removeEventListener('visibilitychange', sync);
        release();
      },
    };
  } catch (error) {
    release();
    throw error;
  }
};
