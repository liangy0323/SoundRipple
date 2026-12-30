<template>
  <base-scrollbar class="script-reader" aria-label="按原文顺序查看分角色剧本">
    <ol class="script-reader__lines">
      <li v-for="(row, index) of props.rows" :key="row.start" class="script-reader__line" :data-issue="!!row.issue">
        <span class="script-reader__index">{{ String(index + 1).padStart(2, '0') }}</span>
        <div class="script-reader__role">
          <strong>{{ row.label }}</strong>
          <small v-if="row.kind">{{ row.kind }}</small>
        </div>
        <div class="script-reader__body">
          <p>{{ row.text }}</p>
          <small v-if="row.issue">待确认 · {{ row.issue }}</small>
        </div>
      </li>
    </ol>
  </base-scrollbar>
</template>

<script setup lang="ts">
import type { ScriptRow } from '@/types';

/**
 * 角色配音前即可逐句查看分析结果，不依赖音色是否存在。
 */
interface Props {
  /**
   * 与 TXT 共用按原文顺序整理的台词。
   */
  rows: readonly ScriptRow[];
}

const props = defineProps<Props>();
</script>

<style lang="scss" scoped>
.script-reader {
  flex: 1;
  &__lines {
    margin: 0;
    padding: 0 var(--desk-pad) 20px;
    list-style: none;
    line-height: 1.75;
    user-select: text;
  }
  &__line {
    display: grid;
    grid-template-columns: 34px minmax(80px, 15%) minmax(0, 1fr);
    gap: 12px;
    padding: 14px 12px;
    overflow-wrap: anywhere;
    border-radius: var(--radius-md);
    content-visibility: auto;
    contain-intrinsic-size: auto 74px;
    &:hover {
      background: var(--bg-card);
    }
    &[data-issue='true'] {
      background: var(--color-warning-soft);
      margin-block: 4px;
    }
  }
  &__index,
  small {
    display: block;
    font-size: var(--font-size-sm);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }
  &__index {
    padding-top: 3px;
  }
  &__body p {
    font-size: var(--font-size-subtitle);
    white-space: pre-wrap;
    margin: 0;
  }
  &__body small {
    color: var(--status-warning);
  }
}
</style>
