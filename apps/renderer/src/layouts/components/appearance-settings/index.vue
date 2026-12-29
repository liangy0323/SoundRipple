<template>
  <base-dialog v-model="isOpen" title="设置">
    <div class="appearance-settings">
      <span>外观主题</span>
      <theme-options />
    </div>
    <p v-if="hasSaveError" class="base-field-error" role="alert">主题保存失败，请重试。</p>
  </base-dialog>
</template>

<script setup lang="ts">
import ThemeOptions from './theme-options.vue';
import { useTheme } from '@/composables';

const isOpen = defineModel<boolean>({ required: true });

const { hasSaveError } = useTheme();
</script>

<style lang="scss" scoped>
.appearance-settings {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 16px;
}
</style>
