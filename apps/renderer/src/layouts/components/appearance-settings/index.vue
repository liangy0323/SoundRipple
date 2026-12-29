<template>
  <base-dialog v-model="isOpen" title="设置">
    <div class="appearance-settings">
      <span>外观主题</span>
      <base-segmented
        :model-value="themeMode"
        :options="themes"
        :disabled="isSaving"
        aria-label="外观主题"
        @update:model-value="handleTheme"
      >
        <template #default="{ option }">
          <base-icon :icon="option.value === 'dark' ? 'Moon' : 'Sun'" :size="15" />
          {{ option.label }}
        </template>
      </base-segmented>
    </div>
    <p v-if="hasSaveError" class="base-field-error" role="alert">主题保存失败，请重试。</p>
  </base-dialog>
</template>

<script setup lang="ts">
import { useTheme } from '@/composables';

const isOpen = defineModel<boolean>({ required: true });

const { themeMode, toggleTheme, isSaving, hasSaveError } = useTheme();

const themes = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

const handleTheme = (mode: string): void => {
  if (mode !== themeMode.value) void toggleTheme();
};
</script>

<style lang="scss" scoped>
.appearance-settings {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 16px;
}
</style>
