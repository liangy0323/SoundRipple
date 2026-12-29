import type { Drama, RecentEpisode } from '@/types';

/**
 * 工作台与侧栏只显示有实际内容的最近三条编辑记录。
 */
export const getRecentEpisodes = (dramas: readonly Drama[]): RecentEpisode[] => {
  const items: RecentEpisode[] = [];
  for (const { id: dramaId, dramaTitle, cover, edited, episodes, latestId } of dramas) {
    const latest = episodes.find((episode) => episode.id === latestId);
    if (latest) items.push({ ...latest, dramaId, dramaTitle, cover, edited });
    if (items.length === 3) break;
  }
  return items;
};
