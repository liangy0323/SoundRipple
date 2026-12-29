import type { RouteRecordRaw } from 'vue-router';

/**
 * 工作台首页。
 */
export const workbenchRoute: RouteRecordRaw = {
  path: '',
  name: 'home',
  component: () => import('@/views/workbench/index.vue'),
  meta: { title: '工作台', sidebar: 'home' },
};
