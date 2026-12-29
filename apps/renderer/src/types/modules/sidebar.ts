import type { Drama, DramaEpisode } from './workbench';

/**
 * 单集保留独立标识，只取所属作品的展示资料。
 */
export type RecentEpisode = DramaEpisode &
  Pick<Drama, 'dramaTitle' | 'cover'> & {
    /**
     * 所属作品标识，用于定位单集路由。
     */
    dramaId: string;
    /**
     * 最近编辑时间的简短文案。
     */
    edited?: string;
  };
