<template>
  <div class="voice-trial">
    <template v-if="hasTrial">
      <voice-player
        v-if="candidate"
        ref="player"
        class="voice-trial__player"
        inline
        :label="props.record?.name"
        :voice="candidate"
        @play="emits('play')"
      />
      <p class="voice-trial__line">{{ props.record?.line }}</p>
    </template>
    <template v-else-if="!recovering">
      <label for="voice-line">试听台词</label>
      <base-textarea id="voice-line" v-model="line" :disabled="!!props.action" :rows="3" placeholder="输入想听的台词" />
      <small :class="{ 'base-field-error': tooLong }">{{
        tooLong ? '台词过长，请缩短后再试。' : '可直接使用示例，也可以改成自己的台词。生成按时长计费。'
      }}</small>
    </template>

    <small v-if="props.record?.pendingLine" class="voice-trial__pending" :title="props.record.pendingLine"
      >新台词「{{ props.record.pendingLine }}」</small
    >
    <p v-if="message" role="status" :class="{ 'base-field-error': playbackError }">{{ message }}</p>
    <footer>
      <base-button
        variant="ghost"
        icon="RotateCcw"
        :disabled="!!props.action || props.record?.stage === 'generating'"
        @click="emits('restart')"
        >重新采集</base-button
      >
      <base-button
        v-if="props.record?.stage === 'generating'"
        :variant="hasTrial ? 'secondary' : 'primary'"
        :disabled="!!props.action"
        @click="reconciling = true"
        >核对账单</base-button
      >
      <base-button
        v-else-if="props.record?.stage === 'download'"
        variant="primary"
        :disabled="!!props.action"
        :loading="props.action === 'download'"
        @click="emits('download')"
        >重试下载</base-button
      >
      <base-button
        v-else-if="hasTrial"
        :disabled="!!props.action"
        :loading="props.action === 'generate'"
        @click="handleRegenerate"
        >重新生成</base-button
      >
      <base-button v-if="playbackError" :disabled="!!props.action" @click="reload++">重新加载</base-button>
      <base-button
        v-else-if="hasTrial"
        :variant="props.record?.stage === 'download' ? 'secondary' : 'primary'"
        :loading="props.action === 'accept'"
        :disabled="!candidate || !!props.action"
        @click="recovering ? (savingPrevious = true) : handleSave()"
        >{{ recovering ? '保存上次试听' : '保存音色' }}</base-button
      >
      <base-button
        v-else-if="!recovering"
        variant="primary"
        :disabled="!canGenerate"
        :loading="props.action === 'generate'"
        @click="confirming = true"
        >生成试听</base-button
      >
    </footer>
    <base-dialog v-if="recovering && hasTrial" v-model="savingPrevious" title="保存上次试听？">
      将保存当前可播放的音频。{{
        props.record?.stage === 'download'
          ? '保存后将放弃新试听的下载，已产生的费用不会撤销。'
          : '新台词的生成结果仍待核对，可稍后在「编辑音色」中核账。'
      }}
      <template #footer>
        <base-button @click="savingPrevious = false">取消</base-button>
        <base-button variant="primary" :disabled="!candidate || !!props.action" @click="handleSave"
          >确认保存</base-button
        >
      </template>
    </base-dialog>
    <base-dialog v-if="!recovering" v-model="confirming" :title="hasTrial ? '重新生成试听' : '确认生成试听'">
      <div class="voice-trial">
        <template v-if="hasTrial">
          <label for="voice-retry-line">试听台词</label>
          <base-textarea id="voice-retry-line" v-model="line" :rows="3" placeholder="输入想听的台词" />
          <small v-if="tooLong" class="base-field-error">台词过长，请缩短后再试。</small>
        </template>
        <span
          >使用已注册的音色生成试听，按原始输出时长 ¥1.00 / 分钟计费，实际以方舟账单为准。{{
            hasTrial ? '重新生成会另行计费，新试听下载成功后替换当前试听。' : ''
          }}</span
        >
      </div>
      <template #footer>
        <base-button @click="confirming = false">取消</base-button>
        <base-button variant="primary" :disabled="!canGenerate" @click="handleGenerate">确认付费生成</base-button>
      </template>
    </base-dialog>
    <base-dialog v-if="props.record?.stage === 'generating'" v-model="reconciling" title="上次生成结果未知">
      请先在方舟控制台核对用量。确认后允许再次生成，可能产生新的费用，本次确认不会发送请求。
      <template #footer>
        <base-button @click="reconciling = false">取消</base-button>
        <base-button
          variant="primary"
          @click="
            reconciling = false;
            emits('reconcile');
          "
          >已核对账单</base-button
        >
      </template>
    </base-dialog>
  </div>
</template>

<script setup lang="ts">
import VoicePlayer from '@/components/business/voice-player/index.vue';
import type { CloneCommand, CloneSummary } from '@soundripple/shared';
import type { Voice } from '@/types';

interface Props {
  /** 待验收的音色。 */
  record?: CloneSummary;
  /** 提交期间锁定台词。 */
  action?: CloneCommand['action'];
}

const props = defineProps<Props>();

interface Emits {
  restart: [];
  save: [line: string, trialRevision?: number];
  generate: [line: string];
  play: [];
  reconcile: [];
  download: [];
}

const emits = defineEmits<Emits>();
const example = '你把表留在这里，明天上午再过来吧。等等，这只表是谁送给你的？';
const line = ref(props.record?.line || example);
const confirming = ref(false);
const reconciling = ref(false);
const savingPrevious = ref(false);
const player = useTemplateRef<InstanceType<typeof VoicePlayer>>('player');
const candidate = shallowRef<Voice>();
const playbackError = ref(false);
const reload = ref(0);

const recovering = computed(() => props.record?.stage === 'generating' || props.record?.stage === 'download');
const hasTrial = computed(() => props.record?.stage === 'trial' || (recovering.value && !!props.record?.pendingLine));
const tooLong = computed(
  () => ('说话人使用@音频1。只读冒号后的台词，不念角色名，不加配乐。\n说话人：' + line.value.trim()).length > 10000
);
const canGenerate = computed(() => !recovering.value && !!line.value.trim() && !tooLong.value && !props.action);
const message = computed(() => {
  if (props.action === 'generate') return '正在生成试听，可以先返回音色库。';
  if (props.action === 'download') return '正在下载已生成的试听。';
  if (props.action === 'accept') return '正在保存音色。';
  if (props.action) return '正在处理，请稍候。';
  if (playbackError.value) return '无法读取试听，请检查工作目录后重新加载，无需再次付费。';
  if (props.record?.stage === 'generating') return '新试听的生成结果未知，请核对用量。';
  if (props.record?.stage === 'download') return '新试听已生成，重试下载不会重新计费。';
  if (hasTrial.value && !candidate.value) return '正在加载试听…';
  return '';
});

const handleRegenerate = (): void => {
  player.value?.pause();
  line.value = props.record?.line || example;
  confirming.value = true;
};

const handleGenerate = (): void => {
  if (!canGenerate.value) return;
  confirming.value = false;
  emits('generate', line.value.trim());
};

const handleSave = (): void => {
  if (!props.record || !candidate.value || props.action) return;
  savingPrevious.value = false;
  emits('save', props.record.line, props.record.trialRevision);
};

// 保存始终关联本次生成的台词。重新生成弹窗中的修改仅在确认付费后提交。
watch(
  [() => props.record, reload],
  async ([record], _, cleanup) => {
    let active = true;
    cleanup(() => {
      active = false;
    });
    candidate.value = undefined;
    playbackError.value = false;
    if (!record || !hasTrial.value) return;
    try {
      const file = await window.electronAPI!.voices.media(record.id, 'sample');
      if (active)
        candidate.value = {
          ...record,
          name: '克隆试听',
          sample: new File([file.bytes], '试听.wav', { type: file.type }),
          source: 'clone',
        };
    } catch {
      if (active) playbackError.value = true;
    }
  },
  { immediate: true }
);

defineExpose({ pause: (): void => player.value?.pause() });
</script>

<style lang="scss" scoped>
.voice-trial {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  &__player {
    background: var(--color-primary-soft);
    border-radius: var(--radius-lg);
    padding: 16px;
    border: 0;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 8px;
    > :first-child {
      margin-right: auto;
    }
  }
  p {
    margin: 0;
    font-size: var(--font-size-md);
  }
  &__line {
    max-height: 8em;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    padding-inline: 16px;
    line-height: 1.8;
  }
  &__pending {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small:not(.base-field-error),
  p:not(.base-field-error) {
    color: var(--text-secondary);
  }
  small {
    font-size: var(--font-size-sm);
  }
}
</style>
