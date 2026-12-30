<template>
  <base-button
    class="review-suggestion__trigger"
    size="sm"
    icon="Sparkles"
    :disabled="waiting || studio.saving"
    @click="handleOpen"
  >
    {{ waiting ? '判断中…' : 'AI 判断' }}
  </base-button>
  <base-dialog v-model="open" title="判断说话人">
    <div class="review-suggestion">
      <strong>已选 {{ props.starts.length }} 句</strong>
      <template v-if="!waiting && !suggestion">
        <base-textarea v-model="requestText" aria-label="判断要求" placeholder="描述这些台词的说话人或判断依据" />
        <small v-if="model"
          >{{ model.model }} · {{ host
          }}<br />将发送所选台词、当前归属、本剧角色名称与编号和判断要求。请求一次，可能产生文本费用。</small
        >
        <small v-else>请在模型管理中启用聊天模型。</small>
        <span v-if="notice" role="status">{{ notice }}</span>
      </template>
      <span v-else-if="waiting" role="status">正在判断所选台词，关闭后不会自动修改。</span>
      <template v-else-if="suggestion">
        <span>建议由「{{ suggestion.name }}」说这 {{ props.starts.length }} 句。</span>
        <small>应用后仅改派所选台词，可撤销本次操作。</small>
      </template>
    </div>
    <template #footer>
      <base-button @click="open = false">{{ waiting ? '关闭' : '取消' }}</base-button>
      <base-button v-if="suggestion" variant="primary" @click="handleApply">应用到所选台词</base-button>
      <base-button v-else-if="!model" variant="primary" @click="handleConfigure">管理模型</base-button>
      <base-button
        v-else
        variant="primary"
        :disabled="waiting || !requestText.trim() || settings.isMutating"
        @click="handleAsk"
      >
        {{ waiting ? '正在判断…' : '确认并请求建议' }}
      </base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { useSettingsStore, useStudioStore } from '@/stores';
import type { StudioSpeaker } from '@/types';

/**
 * 选区或版本变化后旧建议失效，只有用户明确采纳才触发普通批量改派。
 */
interface Props {
  /**
   * 当前作品。
   */
  dramaId: string;
  /**
   * 当前单集。
   */
  episodeId: string;
  /**
   * 勾选的原文起点。
   */
  starts: number[];
  /**
   * 从输入框带入的判断要求。
   */
  instruction: string;
  /**
   * 可供选择的说话人。
   */
  speakers: StudioSpeaker[];
}

const props = defineProps<Props>();

/**
 * 建议没有写权限，采纳后复用制作台的选区校验。
 */
interface Emits {
  /**
   * 只能给原来勾选的句子指定同一名本剧角色。
   */
  apply: [starts: number[], speaker: string];
}

const emits = defineEmits<Emits>();
const settings = useSettingsStore();
const studio = useStudioStore();
const session = studio.getSession(props.dramaId, props.episodeId);
const open = ref(false);
const waiting = ref(false);
const requestText = ref('');
const notice = ref('');
const suggestion = shallowRef<StudioSpeaker>();
const host = computed(() => URL.parse(settings.activeModel?.baseUrl ?? '')?.host);
const model = computed(() => (settings.isLlmReady && host.value ? settings.activeModel : null));

const handleOpen = (): void => {
  requestText.value = props.instruction.trim() || '请判断所选台词是否由同一人说出。无法确定时不要猜测。';
  notice.value = '';
  suggestion.value = undefined;
  open.value = true;
};

const handleConfigure = (): void => {
  open.value = false;
  settings.settingsTab = 'models';
  settings.isSettingsOpen = true;
};

const handleAsk = async (): Promise<void> => {
  const current = model.value;
  if (!current || waiting.value || !open.value || !requestText.value.trim() || settings.isMutating) return;
  waiting.value = true;
  notice.value = '';
  try {
    const id = await studio.suggestSpeaker(props.dramaId, props.episodeId, props.starts, requestText.value.trim(), {
      modelId: current.id,
      model: current.model,
      baseUrl: current.baseUrl,
    });
    if (!open.value) return;
    suggestion.value = props.speakers.find((role) => role.id === id);
    if (!suggestion.value) notice.value = '无法判断为同一位说话人，请逐句核对。';
  } catch {
    notice.value = '未获得有效建议，台词没有改动。请检查模型设置或重新选择台词。';
  } finally {
    waiting.value = false;
  }
};

const handleApply = (): void => {
  if (!open.value || !suggestion.value || waiting.value) return;
  emits('apply', [...props.starts], suggestion.value.id);
  open.value = false;
};

watch([() => props.starts.join(','), () => session.lines, () => props.speakers, model], () => {
  open.value = false;
});
</script>

<style scoped lang="scss">
.review-suggestion {
  display: grid;
  gap: 14px;
  &__trigger {
    border-radius: var(--radius-round);
    font-weight: 400;
    color: var(--text-secondary);
  }

  small {
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
    line-height: 1.7;
    overflow-wrap: anywhere;
  }
}
</style>
