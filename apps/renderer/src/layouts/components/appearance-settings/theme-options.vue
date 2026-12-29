<template>
  <base-segmented
    :model-value="themeMode"
    :options="themes"
    :disabled="isSaving"
    aria-label="外观主题"
    @click.capture="trigger = $event"
    @keydown.capture="trigger = undefined"
    @update:model-value="handleTheme"
  >
    <template #default="{ option }">
      <base-icon :icon="option.value === 'dark' ? 'Moon' : 'Sun'" :size="15" />
      {{ option.label }}
    </template>
  </base-segmented>
</template>

<script setup lang="ts">
import { useTheme } from '@/composables';

const { themeMode, toggleTheme, isSaving } = useTheme();

const themes = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

// 原生单选框在点击后才派发变更事件，先记录本次动画的起点。
let trigger: MouseEvent | undefined;

const handleTheme = (mode: string): void => {
  if (mode !== themeMode.value) void toggleTheme(trigger);
  trigger = undefined;
};
</script>
