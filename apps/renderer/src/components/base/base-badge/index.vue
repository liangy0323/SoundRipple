<template>
  <span class="base-badge" :class="'base-badge--' + props.tone"><slot /></span>
</template>

<script setup lang="ts">
import type { FeedbackTone } from '@/types';

/**
 * 状态标签只传达状态，不接受交互。
 */
interface Props {
  /**
   * 同一语义在提示和标签中保持一致。
   */
  tone?: FeedbackTone | 'neutral';
}

const props = withDefaults(defineProps<Props>(), {
  tone: 'neutral',
});
</script>

<style lang="scss" scoped>
.base-badge {
  display: inline-flex;
  align-items: center;
  line-height: 1;
  font-size: var(--font-size-sm);
  border-radius: var(--radius-sm);
  padding: 5px 8px;
  gap: 5px;
  background: var(--bg-hover);
  color: var(--text-secondary);
  @each $tone in info, success, warning, danger {
    &--#{$tone} {
      background: var(--color-#{$tone}-soft);
      color: var(--status-#{$tone});
    }
  }
}
</style>
