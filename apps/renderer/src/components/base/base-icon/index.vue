<template>
  <component
    :is="icons[props.icon]"
    class="base-icon"
    :size="props.size"
    :stroke-width="props.strokeWidth"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import { icons } from '@/constants';

/**
 * 纯展示图标继承父元素文字颜色，操作名称由外层控件提供。
 */
interface Props {
  /**
   * 工作台登记的 Lucide 图标。
   */
  icon: keyof typeof icons;
  /**
   * 图标边长，单位为像素。
   */
  size?: number;
  /**
   * 默认描边适配桌面紧凑尺寸。
   */
  strokeWidth?: number;
}

const props = withDefaults(defineProps<Props>(), {
  size: 16,
  strokeWidth: 1.8,
});
</script>

<style lang="scss" scoped>
.base-icon {
  flex: none;
  display: inline-block;
  vertical-align: middle;
  pointer-events: none;
}
</style>
