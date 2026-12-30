<template>
  <select v-model="value" class="base-field base-select" :class="{ 'base-select--filter': props.variant === 'filter' }">
    <option v-if="props.placeholder" value="" disabled>{{ props.placeholder }}</option>
    <option v-for="option in props.options" :key="option.value" :value="option.value" :disabled="option.disabled">
      {{ option.label }}
    </option>
  </select>
</template>

<script setup lang="ts">
import type { ControlOption } from '@/types';

const value = defineModel<string>({ required: true });

/**
 * 单选下拉框，保留原生键盘、搜索和自动翻转定位能力。
 */
interface Props {
  /**
   * 工具栏筛选使用内侧焦点提示，避免选中底色向外扩张。
   */
  variant?: 'default' | 'filter';
  /**
   * 每个选项的值在当前列表中唯一。
   */
  options: readonly ControlOption[];
  /**
   * 空字符串对应的未选择提示。
   */
  placeholder?: string;
}

const props = defineProps<Props>();
</script>

<style lang="scss" src="./index.scss" scoped></style>
