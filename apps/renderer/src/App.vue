<template>
  <app-shell />
</template>

<script setup lang="ts">
import AppShell from './layouts/index.vue';
import { useTheme } from '@/composables';

const { themeMode } = useTheme();

watchEffect(() => {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = themeMode.value;
});
</script>
