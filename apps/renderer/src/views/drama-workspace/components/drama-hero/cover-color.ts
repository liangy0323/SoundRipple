import { COVER_PRESETS } from '@/constants';
import type { DramaCover } from '@/types';

// 预设用注册表对象作键，上传封面用 Blob 作键。释放封面时缓存可以随之回收。
const colors = new WeakMap<object, string | undefined>();

/**
 * 按色相聚合不同明暗的同类颜色，避免渐变被分散到许多小色块。
 */
const hueGroup = (r: number, g: number, b: number, max: number, chroma: number): number => {
  if (chroma < 16) return -1;
  const hue = max === r ? (g - b) / chroma : max === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
  return (Math.round(hue * 2) + 12) % 12;
};

/**
 * 按面积和饱和度选取代表色。灰度封面仍保留自身的明暗倾向。
 * 透明像素不参与计算，降低黑白文字对封面底色的影响。
 */
export const dominantColor = (pixels: Uint8ClampedArray): string | undefined => {
  const groups = new Map<number, { red: number; green: number; blue: number; weight: number }>();

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const alpha = pixels[i + 3];
    if (alpha < 32) continue;

    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    const key = hueGroup(r, g, b, max, chroma);
    const group = groups.get(key) ?? { red: 0, green: 0, blue: 0, weight: 0 };
    const weight = alpha * (0.05 + chroma / Math.max(80, max));
    group.red += r * weight;
    group.green += g * weight;
    group.blue += b * weight;
    group.weight += weight;
    groups.set(key, group);
  }

  const [main] = [...groups.values()].sort((a, b) => b.weight - a.weight);
  if (!main) return undefined;
  const channels = [main.red, main.green, main.blue].map((sum) => Math.round(sum / main.weight));
  return `rgb(${channels.join(' ')})`;
};

/**
 * 复用已加载的封面原图，仅在第一次展示时采样。读取失败时由主题提供底色。
 */
export const getCoverColor = (cover: DramaCover, image: HTMLImageElement): string | undefined => {
  const key = typeof cover === 'string' ? COVER_PRESETS[cover] : cover;
  if (colors.has(key)) return colors.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d');
  if (!context) return undefined;

  try {
    context.drawImage(image, 0, 0, 32, 32);
    const color = dominantColor(context.getImageData(0, 0, 32, 32).data);
    colors.set(key, color);
    return color;
  } catch (error) {
    console.warn('无法读取封面主色，使用主题底色。', error);
    return undefined;
  }
};
