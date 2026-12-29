import type { Router, RouterHistory, RouteRecordRaw } from 'vue-router';
import { dramaRoutes, episodeRoute } from './modules/drama';
import { voiceLibraryRoutes } from './modules/voice-library';
import { workbenchRoute } from './modules/workbench';

/**
 * 桌面端只在内存中导航，保持开发地址和打包后的文件地址不变。
 */
export const appRoutes: RouteRecordRaw[] = [
  episodeRoute,
  {
    path: '/',
    component: () => import('@/layouts/index.vue'),
    children: [
      workbenchRoute,
      ...voiceLibraryRoutes,
      ...dramaRoutes,
      { path: ':pathMatch(.*)*', redirect: { name: 'home' } },
    ],
  },
];

/**
 * 内存历史不公开当前位置。只记录游标和末尾，路由内容由 Vue Router 维护。
 */
const createTrackedMemoryHistory = () => {
  const history = createMemoryHistory();
  const position = ref(0);
  const last = ref(0);
  const { push, go } = history;

  history.push = (to, data) => {
    push(to, data);
    position.value++;
    last.value = position.value;
  };

  history.go = (delta, triggerListeners) => {
    position.value = Math.max(0, Math.min(position.value + delta, last.value));
    go.call(history, delta, triggerListeners);
  };

  return {
    history,
    canNavigateBack: computed(() => position.value > 0),
    canNavigateForward: computed(() => position.value < last.value),
  };
};

/**
 * 每个桌面窗口拥有独立的导航历史。
 */
export const createAppRouter = (history: RouterHistory = createMemoryHistory()): Router => {
  const instance = createRouter({ history, routes: appRoutes });
  if (typeof document !== 'undefined') {
    const title = document.title;
    instance.afterEach((to, _from, failure) => {
      if (!failure) document.title = to.meta.title ? `${to.meta.title} · ${title}` : title;
    });
  }
  return instance;
};

const { history, canNavigateBack, canNavigateForward } = createTrackedMemoryHistory();

export { canNavigateBack, canNavigateForward };

export const router = createAppRouter(history);
