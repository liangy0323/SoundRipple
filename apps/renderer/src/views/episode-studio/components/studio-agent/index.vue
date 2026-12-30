<template>
  <aside class="studio-agent" aria-label="AI 编导">
    <header class="studio-agent__header">
      <base-icon icon="Sparkles" :size="19" />
      <strong>AI 编导</strong>
      <small>本地演示</small>
      <base-button variant="icon" icon="PanelRightClose" aria-label="收起 AI 编导" @click="emits('close')" />
    </header>
    <base-scrollbar>
      <div class="studio-agent__conversation">
        <div v-if="!props.messages.length" class="studio-agent__welcome">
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
        <div v-if="props.messages.length" class="studio-agent__answer"><base-icon icon="Info" />{{ props.guide }}</div>
        <div ref="end"></div>
      </div>
    </base-scrollbar>
    <div class="studio-agent__footer">
      <div class="studio-agent__shortcuts">
        <base-button v-for="item in prompts" :key="item" size="sm" @click="handleSend(item)">{{ item }}</base-button>
      </div>
      <ai-prompt-bar
        v-model="text"
        v-model:provider-id="model"
        :models="models"
        label="发送给 AI 编导"
        :disabled="props.busy"
        :placeholder="props.selected ? '例如，改为旁白' : '告诉我想怎样调整这集…'"
        @send="handleSend"
        @configure="handleConfigure"
      >
        <template v-if="props.selected" #context>
          <span class="studio-agent__selection"
            >已引用 {{ props.selected }} 句
            <base-button variant="icon" icon="X" size="sm" aria-label="清除引用" @click="emits('clear')"
          /></span>
        </template>
      </ai-prompt-bar>
      <small>仅在本次会话中保留 · 不调用模型或扣费</small>
    </div>
  </aside>
</template>

<script setup lang="ts">
import AiPromptBar from '@/components/business/ai-prompt-bar/index.vue';
import { useSettingsStore } from '@/stores';
import type { AiPromptModel, EpisodeSession } from '@/types';

/**
 * 右侧编导始终使用当前集、当前校对选区。
 */
interface Props {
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
const model = ref('preview');
const models: AiPromptModel[] = [
  { id: 'preview', name: '本地预览', provider: 'preview', model: '本地预览', levels: [], effort: null },
];
const end = useTemplateRef<HTMLElement>('end');
const prompts = computed(() =>
  props.source ? ['检查原稿', '开始分析原稿'] : props.selected ? ['改为旁白', '查看归属'] : ['检查台词归属', '查看角色']
);

const handleConfigure = (): void => {
  settings.settingsTab = 'models';
  settings.isSettingsOpen = true;
};

const handleSend = (value: string): void => {
  if (props.busy) return;
  emits('command', value);
  text.value = '';
};

watch(
  () => [props.messages, props.intro],
  () => end.value?.scrollIntoView({ block: 'nearest' }),
  { flush: 'post' }
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
