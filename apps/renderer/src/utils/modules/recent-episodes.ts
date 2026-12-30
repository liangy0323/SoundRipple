import { editLabel } from './workspace';
import type { Drama, RecentEpisode } from '@/types';

/**
 * 工作台与侧栏只显示有实际内容的最近三条编辑记录。
 */
export const getRecentEpisodes = (dramas: readonly Drama[]): RecentEpisode[] => {
  const items: RecentEpisode[] = [];
  const recent = dramas.filter((row) => row.latestId).sort((a, b) => (b.latestAt ?? 0) - (a.latestAt ?? 0));
  for (const { id: dramaId, dramaTitle, cover, edited, episodes, latestId, latestAt } of recent) {
    const latest = episodes.find((episode) => episode.id === latestId);
    if (latest) items.push({ ...latest, dramaId, dramaTitle, cover, edited: latestAt ? editLabel(latestAt) : edited });
    if (items.length === 3) break;
  }
  return items;
};
