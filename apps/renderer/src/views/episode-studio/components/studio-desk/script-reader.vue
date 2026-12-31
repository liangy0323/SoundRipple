<template>
  <base-scrollbar class="script-reader" @scrollend="handleScrollEnd" aria-label="按原文顺序查看分角色剧本">
    <ol ref="list" class="script-reader__lines">
      <li
        v-for="(row, index) of props.rows"
        :key="row.start"
        class="script-reader__line"
        :data-issue="!!row.issue"
        :aria-current="index === props.activeLine ? 'true' : undefined"
      >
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
  /** 回听时高亮的台词序号，普通审阅不传。 */
  activeLine?: number;
  /** 暂停时允许自由阅读，继续播放时回到当前句。 */
  playing?: boolean;
}

const props = defineProps<Props>();
const list = useTemplateRef<HTMLOListElement>('list');

// 仅移动剧本视窗，不移动工作台或右侧面板。大跨度跳播直接定位。
const follow = (onlyHidden = false): void => {
  const items = list.value;
  const view = items?.parentElement;
  const line = items?.querySelector<HTMLElement>('[aria-current="true"]');
  if (!view || !line) return;
  const rect = line.getBoundingClientRect();
  const top = rect.top - view.getBoundingClientRect().top;
  const height = view.clientHeight;
  if (onlyHidden && top < height && top + rect.height > 0) return;
  if (top >= 12 && top + rect.height <= height * 0.77) return;
  const offset = top - Math.max(10, (height - rect.height) * 0.45);
  view.scrollBy({
    top: offset,
    behavior:
      Math.abs(offset) > height || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
};
const handleScrollEnd = (): void => {
  if (props.playing) follow(true);
};
watch(
  () => props.activeLine,
  () => follow(),
  { flush: 'post' }
);
watch(
  () => props.playing,
  (playing) => {
    if (playing) follow();
  },
  { flush: 'post' }
);
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!list.value?.parentElement) return;
  observer = new ResizeObserver(() => follow());
  observer.observe(list.value.parentElement);
});
onBeforeUnmount(() => observer?.disconnect());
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
    &[aria-current='true'] {
      color: var(--text-primary);
      background: var(--color-primary-soft);
      box-shadow: inset 3px 0 var(--color-primary);
      .script-reader__index,
      strong,
      small {
        color: var(--color-primary-hover);
      }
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
