import type { Drama } from './workbench';

/**
 * 单集保留独立标识，只取所属作品的展示资料。
 */
export type RecentEpisode = NonNullable<Drama['latest']> &
  Pick<Drama, 'dramaTitle' | 'cover'> & {
    /**
     * 最近编辑时间的简短文案。
     */
    edited?: string;
  };
