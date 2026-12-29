<template>
  <base-icon class="base-loading" icon="LoaderCircle" :size="props.size" />
</template>

<script setup lang="ts">
/**
 * 仅作视觉反馈，外部控件负责设置 aria-busy 和状态文案。
 */
interface Props {
  /**
   * 加载图标边长。
   */
  size?: number;
}

const props = withDefaults(defineProps<Props>(), {
  size: 16,
});
</script>

<style lang="scss" scoped>
@media (prefers-reduced-motion: no-preference) {
  .base-loading {
    animation: spin 850ms linear infinite;
  }
}
@keyframes spin {
  to {
    transform: rotate(1turn);
  }
}
</style>
