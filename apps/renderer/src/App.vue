<template>
  <component :is="preview" v-if="preview" />
  <app-shell v-else />
</template>

<script setup lang="ts">
import AppShell from './layouts/index.vue';
import { useTheme } from '@/composables';

// 临时验收入口仅参与本地开发构建，验收后随预览页一并移除。
const preview =
  process.env.NODE_ENV === 'development'
    ? defineAsyncComponent(() => import('./views/component-preview/index.vue'))
    : null;

const { themeMode } = useTheme();

watchEffect(() => {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = themeMode.value;
});
</script>
