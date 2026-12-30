<template>
  <base-button
    v-if="undo && undo.after === props.source"
    size="sm"
    variant="ghost"
    icon="Undo2"
    :disabled="props.disabled"
    @click="handleUndo"
    >撤销提取</base-button
  >
  <small v-if="state === 'pending'" role="status">正在提取正文…</small>
  <template v-else-if="state === 'failed'">
    <small role="alert">提取失败，已保留原稿</small>
    <base-button
      v-if="settings.isLlmReady"
      size="sm"
      :disabled="props.disabled || settings.isMutating"
      @click="retrying = true"
      >重试提取</base-button
    >
  </template>
  <base-button v-else-if="suggested.length" size="sm" icon="Sparkles" @click="open = true"
    >核对 {{ suggested.length }} 行</base-button
  >
  <small v-else-if="Array.isArray(state)" role="status">AI 建议保留全文</small>
  <small v-else-if="!state" role="status">未提取正文，可手动核对</small>
  <base-dialog v-model="retrying" title="重新提取正文？">
    将本集原稿重新发送给 {{ settings.activeModel?.model }}，可能再次计费。
    <template #footer>
      <base-button @click="retrying = false">取消</base-button>
      <base-button
        variant="primary"
        :disabled="!settings.isLlmReady || settings.isMutating || props.disabled"
        @click="handleRetry"
        >重新提取</base-button
      >
    </template>
  </base-dialog>
  <base-dialog v-model="open" title="确认非正文内容">
    <div class="source-extract">
      <p>AI 标出了 {{ suggested.length }} 行可能与故事无关的内容。请核对，取消勾选即可保留。</p>
      <div class="source-extract__list">
        <label v-for="index in suggested" :key="index">
          <input v-model="selected" type="checkbox" :value="index" />
          <span
            ><small>第 {{ index + 1 }} 行</small>{{ lines[index] }}</span
          >
        </label>
      </div>
    </div>
    <template #footer>
      <base-button @click="handleKeep">全部保留</base-button>
      <base-button variant="primary" :disabled="props.disabled || !selected.length" @click="handleApply"
        >确认排除 {{ selected.length }} 行</base-button
      >
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { useSettingsStore, useStudioStore, useSourceExtractionStore } from '@/stores';
import { excludeSourceLines } from '@soundripple/shared';

/** 仅针对当前打开的单集进行提取。 */
interface Props {
  /** 作品标识。 */
  dramaId: string;
  /** 本集标识。 */
  episodeId: string;
  /** 本地原稿，用于展示准确的原句。 */
  source: string;
  /** 原稿为空或正在提交时禁用。 */
  disabled: boolean;
}
/** 只有用户确认后才应用排除结果。 */
interface Emits {
  /** 按手工编辑原稿的流程写入。 */
  apply: [script: string];
}
const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const settings = useSettingsStore();
const studio = useStudioStore();
const extraction = useSourceExtractionStore();
const session = studio.getSession(props.dramaId, props.episodeId);
const state = computed(() => session.extraction);
const suggested = computed<readonly number[]>(() => (Array.isArray(state.value) ? state.value : []));
const open = ref(false);
const retrying = ref(false);
const selected = ref<number[]>([]);
const lines = computed(() => props.source.split(/\r\n?|\n/u));
const undo = ref<{ before: string; after: string }>();

watch(
  suggested,
  (indices) => {
    selected.value = [...indices];
    open.value = indices.length > 0;
  },
  { immediate: true }
);
watch(
  () => props.source,
  () => {
    if (state.value !== undefined && state.value !== 'confirmed') extraction.confirm(props.dramaId, props.episodeId);
    if (undo.value?.after !== props.source) undo.value = undefined;
  }
);
const handleRetry = async (): Promise<void> => {
  retrying.value = false;
  if (await studio.flush()) await extraction.prepare(props.dramaId, props.episodeId, true);
};
const handleKeep = (): void => {
  extraction.confirm(props.dramaId, props.episodeId);
  open.value = false;
};
const handleApply = (): void => {
  if (props.disabled || !selected.value.length) return;
  const after = excludeSourceLines(props.source, selected.value);
  if (after === props.source) return;
  undo.value = { before: props.source, after };
  handleKeep();
  emits('apply', after);
};
const handleUndo = (): void => {
  if (undo.value?.after !== props.source) return;
  emits('apply', undo.value.before);
  undo.value = undefined;
};
</script>

<style lang="scss" scoped>
.source-extract {
  line-height: 1.7;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
  p {
    margin: 0;
  }
  &__list {
    max-height: 42vh;
    overflow: auto;
    margin-top: 12px;
    label {
      display: flex;
      gap: 10px;
      align-items: baseline;
      padding: 10px;
      cursor: pointer;
      color: var(--text-primary);
      white-space: pre-wrap;
    }
    label:hover {
      background: var(--bg-card);
    }
    input {
      accent-color: var(--color-primary);
    }
    small {
      display: block;
      color: var(--text-secondary);
    }
  }
}
</style>
