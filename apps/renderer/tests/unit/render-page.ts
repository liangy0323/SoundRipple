import { createPinia } from 'pinia';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import type { UnavailableDrama } from '@soundripple/shared';
import App from '@/App.vue';
import { createAppRouter } from '@/router';
import { useStudioStore } from '@/stores';
import { previewVoices, seedPreviewSessions } from '@/views/component-preview/workbench';
import type { Drama, Voice } from '@/types';

/**
 * 每次渲染独立安装桌面路由和会话数据，覆盖真实外壳与子页面。
 */
export const renderPage = async (
  path: string,
  dramas: readonly Drama[] = [],
  voices: readonly Voice[] = previewVoices,
  unavailable: readonly UnavailableDrama[] = []
) => {
  const pinia = createPinia();
  const router = createAppRouter();
  const app = createSSRApp(App).use(pinia).use(router);
  const studio = useStudioStore(pinia);
  studio.dramas = dramas;
  studio.unavailableDramas = unavailable;
  studio.voices = voices;
  seedPreviewSessions(studio);
  await router.push(path);
  await router.isReady();
  return renderToString(app);
};
