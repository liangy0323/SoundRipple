<template>
  <div class="base-segmented" role="radiogroup">
    <label v-for="option in props.options" :key="option.value" class="base-segmented__item">
      <input
        v-model="value"
        class="base-segmented__radio"
        type="radio"
        :name="group"
        :value="option.value"
        :disabled="option.disabled || props.disabled"
      />
      <slot :option="option">{{ option.label }}</slot>
    </label>
  </div>
</template>

<script setup lang="ts" generic="T extends string">
import type { ControlOption } from '@/types';

const value = defineModel<T>({ required: true });

/**
 * 互斥选项组。原生单选按钮保证方向键可切换，Tab 只停在选中项。
 */
interface Props {
  /**
   * 可选项的稳定值和标签。
   */
  options: readonly (ControlOption & { value: T })[];
  /**
   * 同时禁用整组。
   */
  disabled?: boolean;
}

const props = defineProps<Props>();

const group = useId();
</script>

<style lang="scss" src="./index.scss" scoped></style>
