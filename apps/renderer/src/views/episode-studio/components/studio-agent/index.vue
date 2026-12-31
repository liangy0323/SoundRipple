<template>
  <aside class="studio-agent" aria-label="AI 编导">
    <header class="studio-agent__header">
      <base-icon icon="Sparkles" :size="19" />
      <strong>AI 编导</strong>
      <small>{{ props.local ? (active ? '本地 + AI' : '本地指令') : '本地演示' }}</small>
      <base-button variant="icon" icon="PanelRightClose" aria-label="收起 AI 编导" @click="emits('close')" />
    </header>
    <base-scrollbar>
      <div class="studio-agent__conversation">
        <div v-if="!props.messages.length && !props.pending" class="studio-agent__welcome">
          <div class="studio-agent__graphic" aria-hidden="true">
            <svg viewBox="0 0 320 92" fill="none">
              <path
                v-for="i in 21"
                :key="i"
                :d="'M0 47 Q65 ' + (110 - i * 5) + ' 125 47 T220 47 Q265 ' + (10 + i * 4) + ' 320 47'"
                stroke="currentColor"
                stroke-width=".75"
                :opacity="0.15 + i / 48"
              />
            </svg>
            <base-icon icon="Sparkles" :size="28" />
          </div>
          <strong>{{ props.intro }}</strong>
          <p>{{ props.guide }}</p>
        </div>
        <template v-for="(message, index) in props.messages" :key="index">
          <div class="studio-agent__question">{{ message.question }}</div>
          <div class="studio-agent__answer"><base-icon icon="Sparkles" />{{ message.answer }}</div>
        </template>
        <div v-if="props.pending" class="studio-agent__question">{{ props.pending }}</div>
        <div v-else-if="props.messages.length && props.guide" class="studio-agent__answer">
          <base-icon icon="Info" />{{ props.guide }}
        </div>
        <div ref="end"></div>
        <slot name="suggestions" />
      </div>
    </base-scrollbar>
    <div class="studio-agent__footer">
      <div class="studio-agent__shortcuts">
        <base-button v-for="item in prompts" :key="item" size="sm" :disabled="props.busy" @click="handleSend(item)">{{
          item
        }}</base-button>
        <slot name="review" :instruction="text" />
      </div>
      <ai-prompt-bar
        v-model="text"
        v-model:provider-id="model"
        :models="models"
        label="发送给 AI 编导"
        :disabled="props.busy"
        :placeholder="
          props.selected
            ? '例如，改为旁白'
            : props.content && active
              ? '例如，检查第 31–54 句的风险'
              : '告诉我想怎样调整这集…'
        "
        @send="handleSend"
        @effort="handleEffort"
        @configure="handleConfigure"
      >
        <template v-if="props.selected" #context>
          <span class="studio-agent__selection"
            >已引用 {{ props.selected }} 句
            <base-button variant="icon" icon="X" size="sm" aria-label="清除引用" @click="emits('clear')"
          /></span>
        </template>
      </ai-prompt-bar>
      <small v-if="effortError" role="alert">思考强度未保存，请重试。</small>
      <small v-else>{{
        props.content && active
          ? '风险复核会发送台词和角色名，可能计费 · 改派在本地执行'
          : props.local
            ? props.selected
              ? '直接改派在本地执行 · AI 判断需单独确认'
              : '此处指令仅在本地执行 · 原稿分析须单独确认'
            : '仅在本次会话中保留 · 不调用模型或扣费'
      }}</small>
    </div>
  </aside>
</template>

<script setup lang="ts">
import AiPromptBar from '@/components/business/ai-prompt-bar/index.vue';
import { useSettingsStore } from '@/stores';
import type { AiPromptModel, EpisodeSession, ThinkingEffort } from '@/types';

/**
 * 右侧编导始终使用当前集、当前校对选区。
 */
interface Props {
  /**
   * 自建作品仅允许从制作台的确认入口发送原稿。
   */
  local: boolean;
  /** 当前阶段允许按句复核。 */
  content?: boolean;
  /** 当前发送的合规检查请求。 */
  pending?: string;
  /**
   * 本集已保存的指令和反馈。
   */
  messages: EpisodeSession['messages'];
  /**
   * 阶段标题。
   */
  intro: string;
  /**
   * 当前下一步提示。
   */
  guide: string;
  /**
   * 是否尚未分析原稿。
   */
  source: boolean;
  /**
   * 引用的台词数量。
   */
  selected: number;
  /**
   * 制作任务进行中时禁用修改。
   */
  busy: boolean;
}

const props = defineProps<Props>();

/**
 * 禁止交流区直接修改制作进度。
 */
interface Emits {
  /**
   * 发送本地演示指令。
   */
  command: [text: string];
  /**
   * 清除当前台词引用。
   */
  clear: [];
  /**
   * 收起交流区。
   */
  close: [];
}
const emits = defineEmits<Emits>();
const settings = useSettingsStore();
const text = ref('');
const effortError = ref(false);
const active = computed(() => (props.local && settings.isLlmReady ? settings.activeModel : null));
const model = ref('preview');
watch(
  active,
  (value) => {
    model.value = value?.id ?? 'preview';
    effortError.value = false;
  },
  { immediate: true }
);
const models = computed<AiPromptModel[]>(() => {
  const current = active.value;
  if (current)
    return [
      {
        id: current.id,
        name: current.label || current.model,
        provider: current.provider,
        model: current.model,
        levels: current.capability.levels,
        defaultLevel: current.capability.defaultLevel ?? undefined,
        effort: current.effort,
      },
    ];
  const label = props.local ? '本地指令' : '本地预览';
  return [{ id: 'preview', name: label, provider: 'preview', model: label, levels: [], effort: null }];
});
const end = useTemplateRef<HTMLElement>('end');
const prompts = computed(() => {
  if (props.source) return props.local ? ['检查原稿'] : ['检查原稿', '开始分析原稿'];
  return props.selected ? ['改为旁白', '查看归属'] : ['检查台词归属', '查看角色'];
});

const handleConfigure = (): void => {
  settings.settingsTab = 'models';
  settings.isSettingsOpen = true;
};

const handleEffort = async (id: string, effort: ThinkingEffort | null): Promise<void> => {
  if (props.busy || active.value?.id !== id) return;
  try {
    await settings.setThinkingEffort(effort, id);
  } catch {
    if (active.value?.id === id) effortError.value = true;
  }
};

const handleSend = (value: string): void => {
  if (props.busy) return;
  emits('command', value);
  text.value = '';
};

watch(
  () => [props.messages, props.intro, props.busy],
  () => end.value?.scrollIntoView({ block: 'nearest' }),
  { flush: 'post' }
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
