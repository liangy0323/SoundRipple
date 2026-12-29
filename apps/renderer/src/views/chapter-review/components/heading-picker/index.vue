<template>
  <base-dialog v-model="open" title="补标章节">
    <div class="heading-picker">
      <p>从原稿中选择漏识别的标题行，章节将按原文顺序插入。</p>
      <base-input
        v-model="query"
        icon="Search"
        autofocus
        clearable
        placeholder="输入原文中的章节标题"
        aria-label="查找原文标题"
      />
      <base-scrollbar :key="query" class="heading-picker__list">
        <button
          v-for="line in results"
          :key="line.start"
          class="heading-picker__line"
          type="button"
          @click="emits('select', line.start)"
        >
          <small>第 {{ line.number }} 行</small><span>{{ line.title }}</span>
          <base-icon icon="BookmarkPlus" />
        </button>
        <p v-if="!results.length">没有找到匹配的未标记行</p>
        <p v-if="results.length === limit">仅展示前 {{ limit }} 行，请输入关键词缩小范围</p>
      </base-scrollbar>
    </div>
  </base-dialog>
</template>

<script setup lang="ts">
import type { BookManuscript } from '@/types';
import { chapterTitle } from '@/utils';

/**
 * 待核对的原稿。
 */
interface Props {
  /**
   * 以当前标记排除已识别的标题。
   */
  book: BookManuscript;
}

/**
 * 选中原文中的一行。
 */
interface Emits {
  /**
   * 原始文件提取文本中的行首偏移。
   */
  select: [start: number];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const open = defineModel<boolean>({ required: true });
const query = ref('');
const limit = 80;

/**
 * 只渲染有限数量的候选行，保留不同位置的同名标题。
 */
const results = computed(() => {
  const lines: { start: number; title: string; number: number }[] = [];
  if (!open.value) return lines;
  const known = new Set(props.book.headings);
  const search = query.value.trim().toLowerCase();
  let number = 0;
  for (const { index: start = 0, 0: raw } of props.book.text.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    number++;
    const line = raw.trim();
    if (!line || line.length > 100 || known.has(start)) continue;
    const title = chapterTitle(line);
    if (!title || !title.toLowerCase().includes(search)) continue;
    lines.push({ start, title, number });
    if (lines.length === limit) break;
  }
  return lines;
});

watch(open, (value) => {
  if (value) query.value = '';
});
</script>

<style lang="scss" scoped>
.heading-picker {
  display: grid;
  gap: 14px;
  color: var(--text-secondary);
  font-size: var(--font-size-md);

  p {
    margin: 0;
  }

  &__list {
    height: min(42vh, 330px);

    p {
      padding: 20px 0;
      text-align: center;
      color: var(--text-muted);
    }
  }

  &__line {
    display: grid;
    grid-template-columns: 70px 1fr auto;
    gap: 8px;
    align-items: center;
    width: 100%;
    padding: 10px;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: left;
    cursor: pointer;
    overflow-wrap: anywhere;

    small {
      font-size: var(--font-size-sm);
      color: var(--text-muted);
    }

    &:hover,
    &:focus-visible {
      background: var(--color-primary-soft);
      color: var(--color-primary);
    }
  }
}
</style>
