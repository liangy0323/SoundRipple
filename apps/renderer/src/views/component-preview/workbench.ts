import type { CreationActivity, Drama } from '@/types';

export { previewVoices } from './voices';

/**
 * 侧栏和工作台共用的预览数据，只在开发构建中加载。
 */
export const previewDramas: readonly Drama[] = [
  {
    id: 'old-house',
    dramaTitle: '半间古屋',
    cover: 'door',
    edited: '12 分钟前编辑',
    episodeCount: 128,
    completedCount: 0,
    latest: { id: 'old-house-1', episodeTitle: '第一集 · 偏航', duration: 206 },
  },
  {
    id: 'sunset',
    dramaTitle: '落日来信',
    cover: 'letter',
    edited: '昨天 21:36 编辑',
    episodeCount: 36,
    completedCount: 2,
    latest: { id: 'sunset-3', episodeTitle: '第三集 · 未寄出的信', duration: 494 },
  },
  {
    id: 'tide',
    dramaTitle: '潮汐之下',
    cover: 'tide',
    edited: '3 天前编辑',
    episodeCount: 12,
    completedCount: 1,
    latest: { id: 'tide-2', episodeTitle: '第二集 · 远方的灯塔', duration: 348 },
  },
  {
    id: 'island',
    dramaTitle: '雾岛来客',
    cover: 'tide',
    edited: '5 天前编辑',
    episodeCount: 8,
    completedCount: 8,
    latest: { id: 'island-8', episodeTitle: '第八集 · 归航' },
  },
  {
    id: 'courtyard',
    dramaTitle: '巷尾的钟表铺',
    cover: 'door',
    edited: '上周编辑',
    episodeCount: 24,
    completedCount: 9,
    latest: { id: 'courtyard-10', episodeTitle: '第十集 · 时针' },
  },
  {
    id: 'paper',
    dramaTitle: '纸上的春天',
    cover: 'letter',
    edited: '两周前编辑',
    episodeCount: 0,
    completedCount: 0,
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
