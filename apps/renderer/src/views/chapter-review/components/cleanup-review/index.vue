<template>
  <base-button size="sm" variant="ghost" @click="handleOpen">
    复核疑似杂讯 · {{ props.candidates.length }} 条
  </base-button>
  <base-dialog v-model="open" title="复核疑似杂讯" class="cleanup-review" :busy="waiting">
    <div class="cleanup-review__description">
      勾选要略过的行。相同内容只列一次，选择将用于全书。清洗会留空的章节保留原文。
    </div>
    <base-scrollbar v-if="open" :key="offset" class="cleanup-review__lines">
      <base-checkbox
        v-for="(line, i) in batch"
        :key="offset + i"
        :disabled="waiting"
        :model-value="draft.has(offset + i)"
        @update:model-value="handleSelect(offset + i, $event)"
      >
        <span>{{ line }}</span>
      </base-checkbox>
    </base-scrollbar>
    <div v-if="pages > 1" class="cleanup-review__pages">
      <base-button
        variant="icon"
        icon="ChevronLeft"
        aria-label="上一组"
        :disabled="waiting || !offset"
        @click="handlePage(-1)"
      />
      {{ offset / MANUSCRIPT_BATCH + 1 }} / {{ pages }}
      <base-button
        variant="icon"
        icon="ChevronRight"
        aria-label="下一组"
        :disabled="waiting || offset + batch.length >= props.candidates.length"
        @click="handlePage(1)"
      />
    </div>
    <div class="cleanup-review__agent">
      <div v-if="model" class="cleanup-review__description">
        仅发送本组 {{ batch.length }} 条给 {{ model.model }}（{{ host }}），一次文本请求，可能计费。模型建议可手动调整。
      </div>
      <div v-else class="cleanup-review__description">可直接勾选。要用 AI 复核，请先在设置中启用文本模型。</div>
      <base-button
        v-if="model"
        icon="Sparkles"
        size="sm"
        :disabled="waiting || settings.isMutating || reviewed.has(offset)"
        @click="handleReview"
        >{{ waiting ? '复核中…' : reviewed.has(offset) ? '已复核' : 'AI 复核本组' }}</base-button
      >
      <base-button v-else-if="studio.isDesktop" size="sm" @click="handleConfigure">管理模型</base-button>
    </div>
    <small v-if="notice" role="status">{{ notice }}</small>
    <template #footer>
      <base-button :disabled="waiting" @click="open = false">取消</base-button>
      <base-button variant="primary" :disabled="waiting" @click="handleApply"
        >应用到预览（{{ draft.size }}）</base-button
      >
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { MANUSCRIPT_BATCH } from '@soundripple/shared';
import { useSettingsStore, useStudioStore } from '@/stores';
import type { BookManuscript } from '@/types';

const approved = defineModel<number[]>({ required: true });

/**
 * 按原书顺序呈现去重候选。未应用前只保留本次弹窗内的选择。
 */
interface Props {
  /**
   * 所属作品。
   */
  dramaId: string;
  /**
   * 当前原稿和标题位置。
   */
  book: BookManuscript;
  /**
   * 仅供本地勾选的候选行。主进程按目录独立取回实际复核内容。
   */
  candidates: readonly string[];
}

const props = defineProps<Props>();
const settings = useSettingsStore();
const studio = useStudioStore();
const open = ref(false);
const offset = ref(0);
const draft = ref(new Set<number>());
const reviewed = ref(new Set<number>());
const waiting = ref(false);
const notice = ref('');
const pages = computed(() => Math.ceil(props.candidates.length / MANUSCRIPT_BATCH));
const batch = computed(() => props.candidates.slice(offset.value, offset.value + MANUSCRIPT_BATCH));
const host = computed(() => URL.parse(settings.activeModel?.baseUrl ?? '')?.host);
const model = computed(() => (studio.isDesktop && settings.isLlmReady && host.value ? settings.activeModel : null));

const handleOpen = (): void => {
  draft.value = new Set(approved.value);
  reviewed.value.clear();
  offset.value = 0;
  notice.value = '';
  open.value = true;
};

const handlePage = (step: number): void => {
  offset.value += step * MANUSCRIPT_BATCH;
  notice.value = '';
};

const handleSelect = (index: number, checked: boolean): void => {
  if (checked) draft.value.add(index);
  else draft.value.delete(index);
};

const handleConfigure = (): void => {
  open.value = false;
  settings.settingsTab = 'models';
  settings.isSettingsOpen = true;
};

const handleApply = (): void => {
  approved.value = [...draft.value].sort((a, b) => a - b);
  open.value = false;
};

/**
 * 只追加本次复核建议，不覆盖已有选择，失败后仍可以手工完成。
 */
const handleReview = async (): Promise<void> => {
  const current = model.value;
  const original = props.book;
  if (!current || waiting.value || settings.isMutating || reviewed.value.has(offset.value)) return;
  waiting.value = true;
  notice.value = '';
  try {
    const indices = await studio.reviewManuscript({
      id: props.dramaId,
      headings: [...original.headings],
      total: props.candidates.length,
      offset: offset.value,
      director: { modelId: current.id, model: current.model, baseUrl: current.baseUrl },
    });
    if (!open.value || original !== props.book) return;
    for (const index of indices) draft.value.add(index);
    reviewed.value.add(offset.value);
    notice.value = indices.length ? 'AI 建议略过 ' + indices.length + ' 条，已勾选。' : 'AI 建议保留本组全部内容。';
  } catch {
    notice.value = '未获得有效建议，已保留原选择。可手动勾选，重试可能再次计费。';
  } finally {
    waiting.value = false;
  }
};

watch(
  () => props.book,
  () => {
    open.value = false;
  }
);
</script>

<style lang="scss" scoped>
.cleanup-review {
  width: min(560px, 90vw);

  &__lines {
    height: clamp(120px, 32vh, 330px);
    margin-block: 12px;
    padding: 0 14px;
    background: var(--bg-card);
    border-radius: var(--radius-md);

    label {
      display: flex;
      align-items: center;
      line-height: 1.6;
      padding-block: 10px;
      overflow-wrap: anywhere;

      + label {
        border-top: var(--border-workspace);
      }
    }
  }

  &__description,
  small {
    font-size: var(--font-size-md);
    line-height: 1.7;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }

  &__pages,
  &__agent {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
  }

  &__agent {
    margin-block: 12px;
    justify-content: space-between;

    button {
      flex: none;
    }
  }
}
</style>
