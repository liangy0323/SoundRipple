<template>
  <div class="prompt-preview">
    <ai-prompt-bar
      v-model="text"
      v-model:provider-id="providerId"
      :models="availableModels"
      :busy="busy"
      :disabled="disabled"
      label="创作提示词"
      placeholder="描述你想要的声音，比如雨夜里渐渐靠近的脚步声…"
      @effort="handleEffort"
      @configure="managing = true"
      @send="handleSend"
      @stop="handleStop"
    >
      <template v-if="attached" #context>
        <div class="prompt-preview__clip">
          <base-icon icon="AudioLines" />
          雨夜街道.wav
          <base-button
            variant="icon"
            size="sm"
            icon="X"
            aria-label="移除参考音频"
            :disabled="busy || disabled"
            @click="attached = false"
          />
        </div>
      </template>
      <template #tools="{ disabled: locked }">
        <base-button
          variant="icon"
          size="sm"
          icon="Plus"
          aria-label="添加参考音频"
          title="添加示例音频"
          :disabled="locked || attached"
          @click="attached = true"
        />
      </template>
    </ai-prompt-bar>
    <div class="prompt-preview__status">
      <base-spark-loading v-if="busy" :size="16" label="" />
      <span role="status">{{ status || '本地模拟 · Enter 发送，Shift + Enter 换行' }}</span>
      <base-checkbox v-model="disabled" :disabled="busy">禁用输入栏</base-checkbox>
    </div>
  </div>
  <base-dialog v-model="managing" title="管理示例模型">
    <div class="prompt-preview__models">
      <base-checkbox v-for="item in models" :key="item.id" v-model="enabled[item.id]">
        {{ item.name }} · {{ item.model }}
      </base-checkbox>
    </div>
    <template #footer>
      <base-button variant="primary" @click="managing = false">完成</base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import AiPromptBar from '@/components/business/ai-prompt-bar/index.vue';
import { THINKING_EFFORT_LABELS } from '@/constants';
import type { AiPromptModel, AiPromptSendOptions, ThinkingEffort } from '@/types';

const models = ref<AiPromptModel[]>([
  {
    id: 'deepseek-flash',
    provider: 'deepseek',
    name: 'DeepSeek',
    model: 'deepseek-flash',
    levels: ['off', 'low', 'high', 'max'],
    defaultLevel: 'high',
    effort: null,
  },
  {
    id: 'claude-opus',
    provider: 'anthropic',
    name: 'Claude Opus',
    model: 'claude-opus-5-6',
    levels: ['low', 'medium', 'high', 'xhigh', 'max'],
    effort: null,
  },
  {
    id: 'kimi',
    provider: 'kimi',
    name: 'Kimi',
    model: 'kimi-k2.5',
    levels: ['off', 'on'],
    defaultLevel: 'on',
    effort: null,
  },
  {
    id: 'doubao',
    provider: 'doubao',
    name: '豆包',
    model: 'doubao-seed-2-2-turbo-261215',
    levels: ['off', 'low', 'high', 'max'],
    defaultLevel: 'high',
    effort: null,
  },
]);

const enabled = reactive<Record<string, boolean>>(Object.fromEntries(models.value.map(({ id }) => [id, true])));
const providerId = ref(models.value[0].id);
const text = ref('');
const status = ref('');
const attached = ref(false);
const busy = ref(false);
const disabled = ref(false);
const managing = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

const availableModels = computed(() => models.value.filter((item) => enabled[item.id]));

const handleEffort = (id: string, value: ThinkingEffort | null): void => {
  const model = models.value.find((item) => item.id === id);
  if (model) model.effort = value;
};

const handleSend = (prompt: string, options: AiPromptSendOptions): void => {
  const level = options.effort ? THINKING_EFFORT_LABELS[options.effort] : '默认';
  const summary = [options.model, level, attached.value ? '雨夜街道.wav' : '', prompt].filter(Boolean).join(' · ');
  text.value = '';
  attached.value = false;
  busy.value = true;
  status.value = '模拟生成中 · ' + summary;
  timer = setTimeout(() => {
    busy.value = false;
    status.value = '模拟完成 · ' + summary;
  }, 5000);
};

const handleStop = (): void => {
  clearTimeout(timer);
  busy.value = false;
  status.value = '已停止模拟生成';
};

watch(availableModels, (items) => {
  if (!items.some((item) => item.id === providerId.value)) providerId.value = items[0]?.id ?? '';
});

onBeforeUnmount(() => clearTimeout(timer));
</script>

<style lang="scss" scoped>
.prompt-preview {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  &__status,
  &__clip {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--font-size-sm);
    color: var(--text-muted);
  }
  &__clip {
    width: fit-content;
    background: var(--bg-surface);
    border-radius: var(--radius-md);
    padding: 2px 4px 2px 10px;
    color: var(--text-secondary);
  }
  &__status span {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  &__models {
    display: grid;
    gap: 14px;
  }
}
</style>
