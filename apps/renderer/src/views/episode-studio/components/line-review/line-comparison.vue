<template>
  <span class="line-comparison">
    <span class="line-comparison__label">原文</span>
    <span class="line-comparison__original">
      <template v-for="(part, index) in parts" :key="index">
        <template v-if="part.before === part.after">{{ part.before }}</template>
        <del v-else-if="part.before">{{ part.before }}</del>
      </template>
    </span>
    <span class="line-comparison__label line-comparison__label--current">修改后</span>
    <span>
      <template v-for="(part, index) in parts" :key="index">
        <template v-if="part.before === part.after">{{ part.after }}</template>
        <ins v-else-if="part.after">{{ part.after }}</ins>
      </template>
    </span>
  </span>
</template>

<script setup lang="ts">
import { compareLineText } from '@/utils';

/**
 * 多次润色始终与最初的原文对照。
 */
interface Props {
  /**
   * 当前台词在原稿中对应的文字。
   */
  original: string;
  /**
   * 已采纳的配音内容。
   */
  spoken: string;
}

const props = defineProps<Props>();
const parts = computed(() => compareLineText(props.original, props.spoken));
</script>

<style lang="scss" scoped>
.line-comparison {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  align-items: start;
  gap: 6px 10px;
  user-select: text;
  &__label {
    margin-top: 2px;
    padding: 0 6px;
    text-align: center;
    font-size: var(--font-size-sm);
    border-radius: var(--radius-sm);
    color: var(--text-secondary);
    background: var(--bg-surface);
    &--current {
      background: var(--color-primary-soft);
      color: var(--color-primary-hover);
    }
  }
  &__original {
    color: var(--text-secondary);
  }
  del {
    color: var(--status-danger);
    background: var(--color-danger-soft);
  }
  ins {
    color: var(--color-primary-hover);
    background: var(--color-primary-soft);
    font-weight: 600;
    text-decoration: none;
  }
}
</style>
