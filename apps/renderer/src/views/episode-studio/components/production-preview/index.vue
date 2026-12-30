<template>
  <base-dialog
    v-model="open"
    class="production-preview"
    title="确认音频制作"
    :busy="studio.submitting"
    @transitionend.self="handleLeave"
  >
    <div v-if="visible" class="production-preview__body">
      <div class="production-preview__summary">
        <novel-cover class="production-preview__cover" :cover="props.drama.cover" :title="props.drama.dramaTitle" />
        <div class="production-preview__episode">
          <small>{{ props.drama.dramaTitle }}</small>
          <strong>{{ props.episode.episodeTitle }}</strong>
        </div>
        <div v-if="plan" class="production-preview__scope">
          <strong>{{ recording ? '新录 ' + recording + ' 段' : '无需新录' }}</strong>
          <span
            >沿用 {{ reused }} 段<template v-if="downloads"> · 待下载 {{ downloads }} 段</template></span
          >
        </div>
        <span v-else-if="!local">本地演示</span>
      </div>

      <production-list
        v-if="plan || !local"
        :lines="plan?.lines ?? props.session.lines"
        :cast="plan?.cast ?? examples"
        :segments="plan?.segments ?? []"
        :readonly="!!plan?.taskId || studio.submitting"
        @locate="emits('locate', $event)"
      />
      <div v-else class="production-preview__notice" role="status">
        <template v-if="issue">
          <base-icon icon="CircleAlert" :size="24" />
          <strong>第 {{ issue.line }} 句需要核对</strong>
          <span>{{ issue.message }}</span>
          <base-button v-if="!props.recovering" @click="emits('locate', issue.line)">定位到这句</base-button>
          <span v-else>请先取消当前任务，再返回校对。</span>
        </template>
        <template v-else-if="failed">
          <base-icon icon="CircleAlert" :size="24" />
          <strong>{{ uncertain ? '未能确认提交结果' : '暂时无法生成清单' }}</strong>
          <span>{{
            uncertain
              ? '请先在任务中心核对进度和方舟用量，系统不会自动重发。'
              : '请检查本集台词和角色音色是否仍然有效，再重新读取。'
          }}</span>
          <base-button icon="RefreshCw" @click="retry++">重新读取</base-button>
        </template>
        <template v-else>正在核对剧本和音色…</template>
      </div>

      <div v-if="plan" class="production-preview__cost">
        <div>
          <strong>{{ recording ? '火山方舟 · Seed Audio 1.5' : '仅处理已有录音' }}</strong>
          <span v-if="recording">将新录段落的台词、角色名与音色引用发送至方舟。按模型原始输出时长计费。</span>
          <span v-else>{{ downloads ? '凭已有回执继续下载，再在本地合成整集。' : '直接在本地合成整集。' }}</span>
        </div>
        <strong>{{ recording ? plan.pricePerMinute.toFixed(2) + ' 元 / 分钟' : '无新增费用' }}</strong>
      </div>
      <div v-if="plan?.warning" class="production-preview__warning" role="alert">
        <base-scrollbar class="production-preview__risks" aria-label="重复计费风险" tabindex="0">{{
          plan.warning
        }}</base-scrollbar>
        <base-checkbox v-model="acceptRisk" :disabled="studio.submitting"
          >已核对费用，同意重新录制提示的片段</base-checkbox
        >
      </div>
    </div>
    <template #footer>
      <small v-if="!local || plan" class="production-preview__hint">
        <base-icon icon="Info" :size="15" />
        {{
          !local
            ? '仅模拟进度，不生成音频，不产生费用'
            : !plan?.token
              ? '请先配置方舟语音服务'
              : recording
                ? '仅新录部分计费，总价以实际用量为准'
                : '不会请求生成新录音'
        }}
      </small>
      <base-button
        v-if="plan"
        variant="ghost"
        :disabled="studio.submitting"
        icon="ArrowDownToLine"
        @click="emits('download')"
        >导出 TXT</base-button
      >
      <base-button :disabled="studio.submitting" @click="open = false">{{
        props.recovering ? '返回任务' : '返回核对'
      }}</base-button>
      <base-button v-if="plan && !plan.token" variant="primary" @click="handleConfigure">配置语音服务</base-button>
      <base-button v-else-if="plan" variant="primary" :disabled="!canSubmit" @click="handleConfirm">
        {{
          studio.submitting ? '正在提交…' : recording ? '确认费用并开始录制' : downloads ? '继续下载并合成' : '合成整集'
        }}
      </base-button>
      <base-button v-if="!local" variant="primary" :disabled="!canSimulate" @click="handleSimulate"
        >模拟整集制作</base-button
      >
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import ProductionList from './production-list.vue';
import { useSettingsStore, useStudioStore } from '@/stores';
import { voiceSnapshot } from '@/utils';
import type { ProductionPreview, ProductionRole } from '@soundripple/shared';
import type { Drama, DramaEpisode, EpisodeSession, StudioSpeaker } from '@/types';

const open = defineModel<boolean>({ required: true });

/**
 * 制作按钮与渲染球共用此窗口，实际录制不在这里派发。
 */
interface Props {
  /**
   * 用于定位作品库和展示封面。
   */
  drama: Drama;
  /**
   * 当前单集。
   */
  episode: DramaEpisode;
  /**
   * 已确认台词及版本。
   */
  session: EpisodeSession;
  /**
   * 当前角色与选声。
   */
  speakers: StudioSpeaker[];
  /**
   * 任务未取消前只允许复核，不允许切回台词编辑。
   */
  recovering?: boolean;
}

const props = defineProps<Props>();

/**
 * 仅内置示例允许进入模拟流程。
 */
interface Emits {
  /**
   * 播放内置示例的模拟进度。
   */
  start: [];
  /**
   * 导出当前校对稿，保留原文顺序。
   */
  download: [];
  /**
   * 返回校对区域并定位到从一开始的台词序号。
   */
  locate: [number: number];
}

const emits = defineEmits<Emits>();
const studio = useStudioStore();
const settings = useSettingsStore();
const result = shallowRef<ProductionPreview>();
const visible = ref(false);
const failed = ref(false);
const uncertain = ref(false);
const acceptRisk = ref(false);
const retry = ref(0);
const local = studio.isDesktop;
const plan = computed(() => (result.value && 'segments' in result.value ? result.value : undefined));
const issue = computed(() => (result.value && 'line' in result.value ? result.value : undefined));
const reused = computed(() => plan.value?.segments.filter((segment) => segment.action === 'reuse').length ?? 0);
const downloads = computed(() => plan.value?.segments.filter((segment) => segment.action === 'download').length ?? 0);
const recording = computed(() => (plan.value?.segments.length ?? 0) - reused.value - downloads.value);
const canSubmit = computed(
  () =>
    open.value &&
    !!plan.value?.token &&
    (!plan.value.warning || acceptRisk.value) &&
    !studio.submitting &&
    !settings.isMutating
);

// 内置作品没有入库的校对版本，只展示本次会话的分句。
const examples = computed<ProductionRole[]>(() => {
  const present = new Set(props.session.lines.map((line) => line.speaker));
  return props.speakers
    .filter((role) => present.has(role.id))
    .map(({ id, name, voiceId }) => {
      const voice = studio.availableVoices.get(voiceId);
      return { id, name, voiceId, voiceName: voice?.name ?? '音色不可用', source: voice?.source ?? 'system' };
    });
});

const canSimulate = computed(
  () =>
    !local &&
    props.session.stage === 'produce' &&
    props.session.lines.length > 0 &&
    props.session.voiceSnapshot === voiceSnapshot(props.session.lines, props.speakers) &&
    props.session.lines.every(
      (line) =>
        !line.issue &&
        examples.value.some((role) => role.id === line.speaker && studio.availableVoices.has(role.voiceId))
    )
);

const handleSimulate = (): void => {
  if (!canSimulate.value) return;
  open.value = false;
  emits('start');
};

const handleConfigure = (): void => {
  open.value = false;
  settings.settingsTab = 'speech';
  settings.isSettingsOpen = true;
};

const handleConfirm = async (): Promise<void> => {
  const current = plan.value;
  if (!current || !canSubmit.value) return;
  if (await studio.startProduction(current, acceptRisk.value)) {
    open.value = false;
  } else if (plan.value === current) {
    result.value = undefined;
    failed.value = true;
    uncertain.value = true;
  }
};

// 原生对话框的退场动画结束后再卸载列表，避免关窗时高度突变。
const handleLeave = (): void => {
  if (open.value) return;
  visible.value = false;
  result.value = undefined;
};

// 清单仅在本次打开期间有效。迟到的响应不能接管下次打开的窗口。
watch(
  [open, retry],
  async ([opened], _, onCleanup) => {
    if (!opened) return;
    visible.value = true;
    result.value = undefined;
    failed.value = false;
    uncertain.value = false;
    acceptRisk.value = false;
    if (!local) return;
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    try {
      const value = await studio.previewProduction(props.drama.id, props.episode.id);
      if (!stale) result.value = value;
    } catch {
      if (stale) return;
      failed.value = true;
      await studio.checkBindings(props.drama.id);
    }
  },
  { immediate: true }
);

watch([() => props.session.lines, () => props.session.voiceSnapshot, () => props.speakers], () => {
  open.value = false;
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
