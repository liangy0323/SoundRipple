<template>
  <component :is="preview" v-if="preview" />
  <template v-else>
    <app-shell v-model:current="current" :recent-episodes="episodes.slice(0, 3)" @open-settings="isSettingsOpen = true">
      <voice-library v-if="current === 'voices'" v-model="voices" />
      <workbench
        v-else
        v-model:current="current"
        v-model:episodes="episodes"
        :activity="activity"
        :voice-count="voices.length"
      />
    </app-shell>
    <appearance-settings v-model="isSettingsOpen" />
  </template>
</template>

<script setup lang="ts">
import AppShell from './layouts/index.vue';
import AppearanceSettings from './layouts/components/appearance-settings/index.vue';
import VoiceLibrary from './views/voice-library/index.vue';
import Workbench from './views/workbench/index.vue';
import { useTheme } from '@/composables';
import type { CreationActivity, RecentEpisode, Voice } from '@/types';

// 验收页和示例数据仅用于开发，默认启动时直接展示工作台。
const preview =
  process.env.NODE_ENV === 'development' && new URLSearchParams(window.location.search).get('preview') === 'components'
    ? defineAsyncComponent(() => import('./views/component-preview/index.vue'))
    : null;

const { themeMode } = useTheme();

const isSettingsOpen = ref(false);
const current = ref('home');
const episodes = shallowRef<readonly RecentEpisode[]>([]);
const activity = shallowRef<CreationActivity>({});
const voices = shallowRef<readonly Voice[]>([]);

if (process.env.NODE_ENV === 'development' && !preview) {
  void import('./views/component-preview/workbench')
    .then(({ previewEpisodes, previewVoices, createPreviewActivity }) => {
      episodes.value = [...episodes.value, ...previewEpisodes];
      activity.value = createPreviewActivity();
      voices.value = [...voices.value, ...previewVoices];
    })
    .catch((error) => console.error('加载工作台示例失败。', error));
}

watchEffect(() => {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = themeMode.value;
});
</script>
