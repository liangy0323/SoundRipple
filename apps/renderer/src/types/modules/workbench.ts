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

/**
 * 会话内的作品摘要。最近一集只用于恢复编辑，不代表整部作品。
 */
export interface Drama {
  /**
   * 作品标识，支持同名作品独立编辑。
   */
  id: string;
  /**
   * 作品名称。
   */
  dramaTitle: string;
  /**
   * 方形封面预设。
   */
  cover: CoverPreset;
  /**
   * 列表按编辑顺序提供，文案仅用于展示。
   */
  edited: string;
  /**
   * 已确认的剧集数量。
   */
  episodeCount: number;
  /**
   * 演示用的制作进度，不能根据试听片段推断。
   */
  completedCount: number;
  /**
   * 有原稿时才提供最近编辑入口。
   */
  latest?: {
    /**
     * 独立的单集或原稿标识。
     */
    id: string;
    /**
     * 包含集序的标题，整本导入时提示待分集。
     */
    episodeTitle: string;
    /**
     * 已有试听片段秒数。
     */
    duration?: number;
    /**
     * 会话内的原稿。
     */
    script?: string;
  };
}
