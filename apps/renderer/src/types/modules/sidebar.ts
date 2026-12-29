import type { CoverPreset } from './workbench';

/**
 * 最近编辑按单集记录，封面和作品名可由同一作品的多个单集共用。
 */
export interface RecentEpisode {
  /**
   * 在最近编辑列表中唯一的单集标识。
   */
  id: string;
  /**
   * 所属有声剧的名称。
   */
  dramaTitle: string;
  /**
   * 包含集序和标题的展示文案。
   */
  episodeTitle: string;
  /**
   * 默认封面预设。
   */
  cover: CoverPreset;
  /**
   * 最近编辑时间的简短文案。
   */
  edited?: string;
  /**
   * 已有试听片段的秒数，未生成时省略。
   */
  duration?: number;
  /**
   * 本次会话内的原稿。
   */
  script?: string;
}
