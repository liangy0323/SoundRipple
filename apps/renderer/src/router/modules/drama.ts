import type { RouteRecordRaw } from 'vue-router';

/**
 * 列表和作品工作区共用有声剧导航入口。
 */
export const dramaRoutes: RouteRecordRaw[] = [
  {
    path: 'dramas',
    name: 'dramas',
    component: () => import('@/views/drama-hub/index.vue'),
    meta: { title: '有声剧', sidebar: 'dramas' },
  },
  {
    path: 'drama/:dramaId',
    name: 'drama-detail',
    component: () => import('@/views/drama-workspace/index.vue'),
    meta: { title: '作品工作区', sidebar: 'dramas' },
  },
  {
    path: 'drama/:dramaId/chapters',
    name: 'chapter-review',
    component: () => import('@/views/chapter-review/index.vue'),
    meta: { title: '章节确认', sidebar: 'dramas' },
  },
];

/**
 * 制作台使用独立的窗口布局，沿用作品和单集标识。
 */
export const episodeRoute: RouteRecordRaw = {
  path: '/drama/:dramaId/episode/:episodeId',
  name: 'episode',
  component: () => import('@/views/episode-studio/index.vue'),
  meta: { title: '单集制作' },
};
