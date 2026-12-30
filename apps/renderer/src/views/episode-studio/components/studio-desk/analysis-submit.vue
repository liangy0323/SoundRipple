<template>
  <div class="analysis-submit">
    <div class="analysis-submit__notice">
      <base-button
        v-if="model"
        class="analysis-submit__model"
        variant="ghost"
        size="sm"
        icon="Cpu"
        :title="model.baseUrl + ' · 管理模型'"
        @click="handleConfigure"
      >
        <strong>{{ model.model }} · {{ host }}</strong>
        <base-icon icon="ChevronRight" :size="14" />
      </base-button>
      <span v-if="model">
        本集原稿分段发送，附前后文和本剧角色资料。每段同时发起分析和独立复核，两次请求均可能计费。不生成音频。
      </span>
      <span v-else>请先在「模型管理」配置并启用聊天模型。</span>
      <span v-if="props.again">分析成功后将替换当前剧本及校对结果。</span>
    </div>
    <base-button v-if="!model" icon="Cpu" variant="primary" @click="handleConfigure">管理模型</base-button>
    <base-button
      v-else
      icon="Sparkles"
      variant="primary"
      :disabled="props.disabled || isMutating"
      @click="handleConfirm"
    >
      {{ props.again ? '确认重新分析' : '确认并分析原稿' }}
    </base-button>
  </div>
</template>

<script setup lang="ts">
import { useSettingsStore } from '@/stores';
import type { TaskStart } from '@soundripple/shared';

/**
 * 只有桌面自建作品有发送入口，首次与重新分析使用同一份费用说明。
 */
interface Props {
  /**
   * 再次分析成功会替换当前稿。
   */
  again?: boolean;
  /**
   * 空稿和提交过程中不得确认。
   */
  disabled: boolean;
}

const props = defineProps<Props>();

/**
 * 传给主进程的只有当前可见的公开模型标识。
 */
interface Emits {
  /**
   * 明确确认后再请求分析。
   */
  confirm: [director: NonNullable<TaskStart['director']>];
  /**
   * 打开设置前关闭上层原稿对照弹窗。
   */
  configure: [];
}

const emits = defineEmits<Emits>();
const settings = useSettingsStore();
const { activeModel, isLlmReady, isMutating } = storeToRefs(settings);
const host = computed(() => URL.parse(activeModel.value?.baseUrl ?? '')?.host);
const model = computed(() => (isLlmReady.value && host.value ? activeModel.value : null));

const handleConfigure = (): void => {
  emits('configure');
  settings.settingsTab = 'models';
  settings.isSettingsOpen = true;
};

const handleConfirm = (): void => {
  const current = model.value;
  if (!current || props.disabled || isMutating.value) return;
  emits('confirm', { modelId: current.id, model: current.model, baseUrl: current.baseUrl });
};
</script>

<style lang="scss" scoped>
.analysis-submit {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 16px;
  padding-block: 10px;
  &__notice {
    min-width: 0;
    flex: 1;
    display: grid;
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
    line-height: 1.65;
  }
  &__model {
    max-width: 100%;
    min-width: 0;
    width: fit-content;
    padding-inline: 0;
    color: var(--text-primary);
    strong {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-weight: 550;
    }
  }
}
</style>
