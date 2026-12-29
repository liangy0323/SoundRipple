<template>
  <button
    class="base-button"
    :class="['base-button--' + props.variant, 'base-button--' + props.size]"
    :type="props.type"
    :disabled="props.disabled || props.loading"
    :aria-busy="props.loading || undefined"
  >
    <base-loading v-if="props.loading" />
    <base-icon v-else-if="props.icon" :icon="props.icon" />
    <slot />
  </button>
</template>

<script setup lang="ts">
/**
 * 导入类型声明
 */
import type { icons } from '@/constants';

/**
 * 通用操作按钮，原生事件与无障碍属性直接透传到按钮。
 */
interface Props {
  /**
   * 默认避免意外提交表单。
   */
  type?: 'button' | 'submit' | 'reset';
  /**
   * 按操作优先级和风险选择外观。
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
  /**
   * 与输入控件共用高度规范。
   */
  size?: 'sm' | 'md' | 'lg';
  /**
   * 左侧图标，纯图标按钮需要提供 aria-label。
   */
  icon?: keyof typeof icons;
  /**
   * 是否禁止操作。
   */
  disabled?: boolean;
  /**
   * 处理中替换前置图标并阻止重复提交。
   */
  loading?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  type: 'button',
  variant: 'secondary',
  size: 'md',
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
