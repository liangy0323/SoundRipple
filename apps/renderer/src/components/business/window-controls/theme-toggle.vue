<template>
  <button
    class="theme-toggle"
    type="button"
    :title="label"
    :aria-label="label"
    :disabled="isSaving"
    @click="handleToggleTheme"
  >
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <g v-if="themeMode === 'dark'">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" />
      </g>
      <path v-else d="M20.8 14.2A9 9 0 0 1 9.8 3.2a9 9 0 1 0 11 11Z" />
    </svg>
    <span v-if="hasSaveError" class="theme-toggle__error" role="alert">主题保存失败，请重试</span>
  </button>
</template>

<script setup lang="ts">
import { useTheme } from '@/composables';

const { themeMode, isSaving, hasSaveError, toggleTheme: handleToggleTheme } = useTheme();
const label = computed(() => (themeMode.value === 'dark' ? '切换到浅色主题' : '切换到深色主题'));
</script>

<style lang="scss" scoped>
.theme-toggle__error {
  position: absolute;
  right: 100%;
  white-space: nowrap;
  font-size: var(--font-size-sm);
}
</style>
