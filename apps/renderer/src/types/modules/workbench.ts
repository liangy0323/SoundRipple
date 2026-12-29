import type { COVER_PRESETS } from '@/constants';

/**
 * 与内置封面注册表保持一致。
 */
export type CoverPreset = keyof typeof COVER_PRESETS;

/**
 * 工作台发起创作的三种起点。
 */
export type CreationMode = 'new' | 'book' | 'single';

/**
 * 创作日历使用本地日期作为键，数值代表当日编辑次数。
 */
export type CreationActivity = Readonly<Record<string, number>>;
