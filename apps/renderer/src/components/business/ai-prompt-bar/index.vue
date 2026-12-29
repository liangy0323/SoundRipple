<template>
  <div class="ai-prompt-bar" role="group" :aria-label="props.label">
    <div v-if="$slots.context" class="ai-prompt-bar__context">
      <slot name="context" />
    </div>

    <textarea
      ref="editorRef"
      v-model="text"
      class="ai-prompt-bar__editor"
      :aria-label="props.label"
      :placeholder="props.placeholder"
      :disabled="props.disabled"
      rows="1"
      @compositionstart="handleCompositionStart"
      @compositionend="handleCompositionEnd"
      @keydown.enter.exact="handleEnter"
    />

    <div class="ai-prompt-bar__tools">
      <slot name="tools" :disabled="isToolbarDisabled" />
      <base-button
        v-if="!props.models.length"
        variant="ghost"
        size="sm"
        icon="Cpu"
        :disabled="isToolbarDisabled"
        @click="emits('configure')"
      >
        前往配置模型
      </base-button>
      <template v-else>
        <button
          type="button"
          class="ai-prompt-bar__model"
          :popovertarget="modelPanelId"
          :disabled="isToolbarDisabled"
          :aria-label="'聊天模型，' + (activeModel?.name ?? '未选择')"
          :title="activeModel?.model"
        >
          <provider-logo :provider="activeModel?.provider ?? ''" />
          <span>{{ activeModel?.name ?? '选择模型' }}</span>
          <base-icon class="ai-prompt-bar__arrow" icon="ChevronDown" :size="14" />
        </button>
        <div
          :id="modelPanelId"
          class="base-layer ai-prompt-bar__options"
          popover="auto"
          role="group"
          aria-label="聊天模型"
        >
          <button
            v-for="item in props.models"
            :key="item.id"
            type="button"
            class="ai-prompt-bar__option"
            :popovertarget="modelPanelId"
            popovertargetaction="hide"
            :aria-pressed="providerId === item.id"
            :disabled="isToolbarDisabled"
            @click="providerId = item.id"
          >
            <provider-logo class="ai-prompt-bar__logo" :provider="item.provider" />
            <span class="ai-prompt-bar__name">
              {{ item.name }}
              <small v-if="item.model !== item.name">{{ item.model }}</small>
            </span>
            <base-icon v-if="providerId === item.id" class="ai-prompt-bar__check" icon="Check" />
          </button>
          <div class="ai-prompt-bar__footer">
            <base-button
              variant="ghost"
              size="sm"
              icon="Settings2"
              :disabled="isToolbarDisabled"
              :popovertarget="modelPanelId"
              popovertargetaction="hide"
              @click="emits('configure')"
            >
              管理模型…
            </base-button>
          </div>
        </div>
      </template>
      <effort-picker
        v-if="activeModel?.levels.length"
        :key="activeModel.id"
        :levels="activeModel.levels"
        :default-level="activeModel.defaultLevel"
        :model-value="effort"
        :disabled="isToolbarDisabled"
        @update:model-value="emits('effort', providerId, $event)"
      />
      <button
        type="button"
        class="ai-prompt-bar__send"
        :class="{ 'ai-prompt-bar__send--busy': props.busy }"
        :disabled="!props.busy && !canSend"
        :aria-label="props.busy ? '停止生成' : '发送'"
        :title="props.busy ? '停止生成' : '发送 (Enter)，换行 (Shift + Enter)'"
        @click="handleAction"
      >
        <base-icon v-if="props.busy" icon="Square" :size="12" fill="currentColor" aria-hidden="true" />
        <base-icon v-else icon="ArrowUp" :size="18" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import ProviderLogo from '@/components/business/provider-logo/index.vue';
import EffortPicker from './effort-picker.vue';
import type { AiPromptModel, AiPromptSendOptions, ThinkingEffort } from '@/types';

const text = defineModel<string>({ required: true });
const providerId = defineModel<string>('providerId', { required: true });

/**
 * 多场景复用的 AI 对话输入栏。
 */
interface Props {
  /**
   * 读屏标签与输入分组名称
   */
  label: string;

  /**
   * 可选的模型配置及各自的思考偏好。
   */
  models: readonly AiPromptModel[];

  /**
   * 输入框占位文案
   */
  placeholder: string;

  /**
   * 是否禁用输入与工具栏交互
   */
  disabled?: boolean;

  /**
   * 是否处于生成或整理中（发送按钮切换为停止按钮）
   */
  busy?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
  busy: false,
});

/**
 * 输入栏只上报操作，模型配置和生成任务由页面管理。
 */
interface Emits {
  /**
   * 提交非空文本，并附带当前激活的模型与思考强度偏好
   */
  send: [text: string, options: AiPromptSendOptions];

  /**
   * 请求停止当前正在进行的生成或整理
   */
  stop: [];

  /**
   * 修改指定模型的思考偏好。
   */
  effort: [providerId: string, value: ThinkingEffort | null];

  /**
   * 请求打开模型管理。
   */
  configure: [];
}

const emits = defineEmits<Emits>();

const modelPanelId = useId();
const editorRef = useTemplateRef<HTMLTextAreaElement>('editorRef');
let isComposing = false;

const activeModel = computed(() => props.models.find((item) => item.id === providerId.value));

const effort = computed(() => {
  const current = activeModel.value;
  return current?.effort && current.levels.includes(current.effort) ? current.effort : null;
});

const isToolbarDisabled = computed(() => props.disabled || props.busy);
const canSend = computed(() => !isToolbarDisabled.value && !!activeModel.value && !!text.value.trim());

const focus = (options?: FocusOptions): void => {
  editorRef.value?.focus(options);
};

const send = (): void => {
  const current = activeModel.value;
  if (!current || !canSend.value) {
    return;
  }

  emits('send', text.value.trim(), {
    providerId: current.id,
    model: current.model,
    effort: effort.value,
  });
  focus({ preventScroll: true });
};

const handleAction = (): void => {
  if (props.busy) {
    emits('stop');
    return;
  }
  send();
};

const handleCompositionStart = (): void => {
  isComposing = true;
};

const handleCompositionEnd = (): void => {
  isComposing = false;
};

// 中文输入法用回车确认候选词时，不能同时提交消息。
const handleEnter = (event: KeyboardEvent): void => {
  if (event.isComposing || event.keyCode === 229 || isComposing) {
    return;
  }
  event.preventDefault();
  send();
};

defineExpose({ focus });
</script>

<style lang="scss" src="./index.scss" scoped></style>
