import type { CreationActivity, RecentEpisode } from '@/types';

export { previewVoices } from './voices';

/**
 * 侧栏和工作台共用的预览数据，只在开发构建中加载。
 */
export const previewEpisodes: readonly RecentEpisode[] = [
  {
    id: 'old-house-1',
    dramaTitle: '半间古屋',
    episodeTitle: '第一集 · 偏航',
    cover: 'door',
    edited: '12 分钟前编辑',
    duration: 206,
  },
  {
    id: 'sunset-3',
    dramaTitle: '落日来信',
    episodeTitle: '第三集 · 未寄出的信',
    cover: 'letter',
    edited: '昨天 21:36 编辑',
    duration: 494,
  },
  {
    id: 'tide-2',
    dramaTitle: '潮汐之下',
    episodeTitle: '第二集 · 远方的灯塔',
    cover: 'tide',
    edited: '3 天前编辑',
    duration: 348,
  },
];

/**
 * 固定种子生成近两年的创作记录，切换年份后保持一致。
 */
export const createPreviewActivity = (): CreationActivity => {
  const today = new Date();
  const records: Record<string, number> = {};
  let seed = 23131;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const start = Date.UTC(today.getFullYear() - 1, 0, 1);
  const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  for (let day = start; day <= end; day += 86400000) {
    if (random() < 0.42 + 0.22 * Math.cos((day / 86400000) * 0.085) || day === end) {
      records[new Date(day).toISOString().slice(0, 10)] = 1 + Math.floor(random() ** 1.6 * 4);
    }
  }
  return records;
};
