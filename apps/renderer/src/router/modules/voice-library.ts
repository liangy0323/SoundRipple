import type { RouteRecordRaw } from 'vue-router';

/**
 * 克隆与编辑共用音色库的筛选状态。
 */
export const voiceLibraryRoutes: RouteRecordRaw[] = [
  {
    path: 'voices',
    name: 'voices',
    component: () => import('@/views/voice-library/index.vue'),
    meta: { title: '我的音色', sidebar: 'voices' },
    children: [
      {
        path: 'clone/:voiceId?',
        name: 'voice-clone',
        component: () => import('@/views/voice-library/components/clone-studio/index.vue'),
        meta: { title: '音色克隆', sidebar: 'voices' },
      },
    ],
  },
];
