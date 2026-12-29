<template>
  <component :is="preview" v-if="preview" />
  <template v-else>
    <router-view />
    <work-dialog />
  </template>
</template>

<script setup lang="ts">
import WorkDialog from '@/components/business/work-dialog/index.vue';
import { useTheme } from '@/composables';
import { useStudioStore } from '@/stores';

// 验收页和示例数据仅用于开发，默认启动时直接展示工作台。
const preview =
  process.env.NODE_ENV === 'development' && new URLSearchParams(window.location.search).get('preview') === 'components'
    ? defineAsyncComponent(() => import('./views/component-preview/index.vue'))
    : null;

const { themeMode } = useTheme();

if (process.env.NODE_ENV === 'development' && !preview) {
  const studio = useStudioStore();
  const { dramas, activity, voices } = storeToRefs(studio);
  void import('./views/component-preview/workbench')
    .then(({ previewDramas, previewVoices, seedPreviewSessions, createPreviewActivity }) => {
      dramas.value = [...dramas.value, ...previewDramas];
      activity.value = createPreviewActivity();
      voices.value = [...voices.value, ...previewVoices];
      seedPreviewSessions(studio);
    })
    .catch((error) => console.error('加载工作台示例失败。', error));
}

watchEffect(() => {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = themeMode.value;
});
</script>
