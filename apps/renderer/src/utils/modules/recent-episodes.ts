import type { Drama, RecentEpisode } from '@/types';

/**
 * 工作台与侧栏只显示有实际内容的最近三条编辑记录。
 */
export const getRecentEpisodes = (dramas: readonly Drama[]): RecentEpisode[] => {
  const items: RecentEpisode[] = [];
  for (const { dramaTitle, cover, edited, latest } of dramas) {
    if (latest) items.push({ ...latest, dramaTitle, cover, edited });
    if (items.length === 3) break;
  }
  return items;
};
