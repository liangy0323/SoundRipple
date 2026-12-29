import door from '@/assets/images/covers/door.webp';
import letter from '@/assets/images/covers/letter.webp';
import tide from '@/assets/images/covers/tide.webp';

/**
 * 预设只存底图和名称，作品改名后仍可使用同一张封面。
 */
export const COVER_PRESETS = {
  door: { name: '雾中古门', src: door },
  letter: { name: '落日来信', src: letter },
  tide: { name: '深海鲸', src: tide },
} as const;
