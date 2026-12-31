<template>
  <section class="studio-progress" :class="{ 'studio-progress--active': running }" aria-label="本集任务进度">
    <div
      class="studio-progress__body"
      :class="{ 'studio-progress__body--review': props.reviewModel || props.needsModel }"
    >
      <div ref="orb" class="studio-progress__orb" aria-hidden="true">
        <base-crystal-loading v-if="running" dust :canvas-size="208" />
        <span v-else class="studio-progress__mark"><base-icon :icon="queued ? 'Clock3' : 'Pause'" :size="34" /></span>
      </div>
      <h1 aria-live="polite">{{ heading }}</h1>
      <p class="studio-progress__title" :title="props.title">{{ props.title }}</p>
      <div class="studio-progress__card">
        <header>
          <base-icon :icon="prepare ? 'Sparkles' : 'AudioLines'" :size="17" />
          <strong>{{ directing ? '剧本进度' : prepare ? 'AI 编导 · 制作剧本' : '整集音频制作' }}</strong>
          <small v-if="!props.task.directed && !recording">本地演示</small>
          <span v-if="directing" class="studio-progress__count">{{
            props.task.lineCount
              ? '已复核 ' + props.task.lineCount + ' 句'
              : '原稿 ' + props.count.toLocaleString() + ' 字'
          }}</span>
          <b v-if="recording">{{ recording.completed }} / {{ recording.total }} 段就绪</b>
          <b v-else>{{ queued ? '排队中' : waiting && !activity ? '分析与复核中' : props.task.progress + '%' }}</b>
        </header>
        <div v-if="!queued" class="studio-progress__track">
          <progress
            :value="recording?.completed ?? (waiting ? undefined : props.task.progress)"
            :max="recording?.total ?? 100"
            :aria-label="heading"
          ></progress>
        </div>
        <div v-if="directing" class="studio-progress__work">
          <div class="studio-progress__meta">
            <span
              ><i class="studio-progress__signal" aria-hidden="true"><i v-for="i in 5" :key="i" /></i
              >{{ readingStatus }}</span
            >
            <time v-if="activity">本段用时 {{ clock }}</time>
          </div>
          <div class="studio-progress__excerpt">
            <p :key="activity?.start">
              {{
                excerpt ||
                (props.task.lineCount ? '已保存复核结果，正在整理下一段原稿…' : '正在读取本集原稿与角色资料…')
              }}
            </p>
          </div>
          <div class="studio-progress__reads" aria-live="polite">
            <div
              v-for="step in readings"
              :key="step.label"
              class="studio-progress__read"
              :class="{ 'studio-progress__read--done': step.done }"
            >
              <base-icon v-if="step.done" icon="CircleCheck" :size="16" />
              <i
                v-else
                class="studio-progress__pulse"
                :class="{ 'studio-progress__pulse--idle': !activity }"
                aria-hidden="true"
              ></i>
              <span>{{ step.label }}</span>
              <small>{{ step.done ? '已完成' : activity ? '进行中' : '准备中' }}</small>
            </div>
          </div>
        </div>
        <footer v-else>
          <span>{{ detail }}</span>
          <span v-if="waitingForAudio" class="studio-progress__elapsed">已等待 {{ elapsed }} 秒</span>
          <span v-if="props.task.directed && props.task.lineCount" class="studio-progress__elapsed">
            已复核 {{ props.task.lineCount }} 句
          </span>
          <span v-else-if="prepare && !retry">原稿 {{ props.count.toLocaleString() }} 字</span>
        </footer>
        <div v-if="diagnostic" class="studio-progress__diagnostic">
          <span v-if="diagnostic.statusCode || diagnostic.errorCode">
            {{
              [diagnostic.statusCode && 'HTTP ' + diagnostic.statusCode, diagnostic.errorCode]
                .filter(Boolean)
                .join(' · ')
            }}
          </span>
          <span v-if="diagnostic.requestId">请求 ID {{ diagnostic.requestId }}</span>
          <span v-if="props.task.reason === 'RECEIPT_UNKNOWN'">请先核对方舟用量，重新录制可能重复计费。</span>
          <span v-else-if="props.task.reason === 'RECORDING_DOWNLOAD'">已保留回执，继续时只下载本段。</span>
          <span v-else-if="props.task.reason === 'RECORDING_EXPIRED'">重新录制可能再次计费，请先核对方舟用量。</span>
        </div>
        <div v-if="recording && (segment || recording.durationMs)" class="studio-progress__segment">
          <span v-if="segment" :title="segment">{{ segment }}</span>
          <span v-if="recording.durationMs"
            >方舟已返回的计费时长 {{ (recording.durationMs / 1000).toFixed(2) }} 秒</span
          >
        </div>
      </div>
      <p v-if="props.needsModel" class="studio-progress__hint">启用文本模型后，可直接将本段交给 AI 编导复核。</p>
      <p v-if="props.reviewModel" class="studio-progress__hint">
        返回编导会结束本次任务，保留已录片段。仅发送上方范围的台词和角色名给 {{ props.reviewModel }}，可能产生文本费用。
      </p>
      <div class="studio-progress__actions" :inert="props.reviewing">
        <base-button
          v-if="props.reviewModel"
          variant="primary"
          icon="Sparkles"
          :loading="props.reviewing"
          @click="emits('review')"
          >返回并交给 AI 编导</base-button
        >
        <base-button variant="ghost" :disabled="leaving || stopping" @click="emits('cancel')">取消任务</base-button>
        <base-button v-if="props.needsModel" icon="Cpu" @click="handleConfigure">设置编导模型</base-button>
        <base-button v-else-if="configure" icon="Cpu" @click="handleConfigure">{{
          recording ? '语音服务' : '管理模型'
        }}</base-button>
        <base-button
          v-if="recording && (paused || retry) && props.canRecover && !restart"
          :variant="props.reviewModel ? 'ghost' : 'primary'"
          icon="AudioLines"
          :disabled="leaving"
          @click="emits('confirm')"
          >核对剩余范围</base-button
        >
        <base-button
          v-else-if="!restart && !(recording && (paused || retry))"
          :icon="paused || retry ? 'Play' : 'Pause'"
          :disabled="leaving || stopping"
          @click="jobs.togglePause(props.task)"
        >
          {{ retry ? '重试' : paused ? '继续' : '暂停' }}
        </base-button>
        <base-button
          :variant="recording && (paused || retry) ? 'secondary' : 'primary'"
          :icon="paused || retry ? 'ArrowLeft' : 'Minimize2'"
          :disabled="leaving"
          @click="handleBackground"
        >
          {{ paused || retry ? '返回作品' : '后台运行' }}
        </base-button>
      </div>
      <p class="studio-progress__hint">{{ hint }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useSettingsStore, useStudioTasksStore } from '@/stores';
import { recordingError } from '@/utils';
import type { EpisodeTask } from '@/types';

/**
 * 进度页和悬浮任务中心读取同一条记录。
 */
interface Props {
  /**
   * 本集进行中、排队中或暂停的任务。
   */
  task: EpisodeTask;
  /**
   * 作品和剧集标题。
   */
  title: string;
  /**
   * 原稿有效字数。
   */
  count: number;
  /** 仅从本页已有的单集原稿截取本段，后台事件不附原文。 */
  source?: string;
  /**
   * 当前稿仍满足第一次确认，可查看恢复清单。
   */
  canRecover?: boolean;
  /** 当前可用且已确认范围的文本模型。 */
  reviewModel?: string;
  /** 输入被拒但未启用编导模型。 */
  needsModel?: boolean;
  /** 等待任务结束回执，避免重复提交。 */
  reviewing?: boolean;
}

/**
 * 离开页面与取消任务分开处理。
 */
interface Emits {
  /**
   * 返回作品，保留任务。
   */
  background: [];
  /**
   * 停止当前任务，录制回执和已验证的片段由工作区保留。
   */
  cancel: [];
  /** 结束受阻任务并将当前段交给编导。 */
  review: [];
  /**
   * 只展示新清单，不直接恢复付费请求。
   */
  confirm: [];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const jobs = useStudioTasksStore();
const settings = useSettingsStore();
const orb = useTemplateRef<HTMLElement>('orb');
const leaving = ref(false);
const prepare = computed(() => props.task.mode === 'prepare');
const recording = computed(() => props.task.recording);
const running = computed(() => props.task.status === 'running');
const directing = computed(() => props.task.directed && running.value);
const activity = computed(() => (directing.value ? props.task.activity : undefined));
const excerpt = computed(() => {
  const part = activity.value;
  if (!part || !props.source || part.end > props.source.length) return '';
  return props.source.slice(part.start, part.end).trim().replace(/\s+/g, ' ');
});
const readingStatus = computed(() => {
  if (!activity.value) return props.task.lineCount ? '准备下一段' : '准备读稿';
  if (activity.value.analyzed && activity.value.reviewed) return '正在比对标注';
  return excerpt.value ? '正在读稿 · 本段 ' + excerpt.value.replace(/\s/g, '').length + ' 字' : '正在读稿';
});
const readings = computed(() => [
  { label: '识别旁白与对白', done: activity.value?.analyzed },
  { label: '独立复核说话人', done: activity.value?.reviewed },
]);
const elapsed = ref(0);
const clock = computed(() =>
  [Math.floor(elapsed.value / 60), elapsed.value % 60].map((n) => String(n).padStart(2, '0')).join(':')
);
const waiting = computed(() => props.task.directed && running.value && props.task.lineCount === 0);
const queued = computed(() => props.task.status === 'queued');
const paused = computed(() => props.task.status === 'paused');

const stopping = computed(() => props.task.status === 'stopping');
const retry = computed(() => props.task.status === 'failed' || props.task.status === 'blocked');
const diagnostic = computed(() => (retry.value ? recording.value?.diagnostic : undefined));
const waitingForAudio = computed(() =>
  running.value && recording.value?.phase === 'recording' ? recording.value.since : undefined
);
const segment = computed(() => {
  const part = recording.value;
  if (!part?.firstLine || !part.lastLine || queued.value || part.phase === 'merging') return '';
  const range = part.firstLine === part.lastLine ? String(part.firstLine) : part.firstLine + '–' + part.lastLine;
  return ['第 ' + range + ' 句', part.roles?.join('、')].filter(Boolean).join(' · ');
});
const restart = computed(
  () =>
    ['DIRECTOR_CHANGED', 'DIRECTOR_LIMIT', 'SOURCE_CHANGED'].includes(props.task.reason ?? '') ||
    (recording.value && !props.canRecover && (retry.value || paused.value))
);
const configure = computed(() =>
  ['DIRECTOR_AUTH', 'DIRECTOR_CONFIG', 'RECORDING_CONFIG', 'RECORDING_AUTH'].includes(props.task.reason ?? '')
);
const FAILURE: Record<string, string> = {
  DIRECTOR_CONFIG: '模型配置不可用，请检查模型和代理设置。',
  DIRECTOR_CHANGED: '模型、连接或角色资料已更改，请取消任务后重新分析。',
  DIRECTOR_NETWORK: '无法连接模型，请检查网络或代理。',
  DIRECTOR_RESPONSE: '模型返回的内容不完整或格式无效。',
  DIRECTOR_FORMAT: '模型返回的台词标注格式有误。',
  DIRECTOR_COVERAGE: '本段标注编号与原稿不符，无法逐句核对。',
  DIRECTOR_LIMIT: '本段超出模型处理范围，请取消后检查本集原稿和角色资料。',
  DIRECTOR_INTERRUPTED: '分析已中断。',
  DIRECTOR_AUTH: '模型验证失败，请检查密钥和访问权限。',
  DIRECTOR_RATE: '模型请求受限，请稍后重试。',
  DIRECTOR_TIMEOUT: '模型等待超时，请检查用量后决定是否重试。',
  RECORDING_CONFIG: '语音服务配置已变化，请检查方舟密钥和代理。',
  RECORDING_AUTH: '语音服务验证失败，请检查密钥和访问权限。',
  RECORDING_DOWNLOAD: '下载中断，已有回执的片段将继续下载，不会再次录制。',
  RECORDING_EXPIRED: '下载链接已失效，重新录制可能再次计费。请先核对方舟用量。',
  RECORDING_MEDIA: '未能校验或合成音频。请检查工作目录与磁盘空间。',
  RECORDING_INTERRUPTED: '录制已中断，已完成的片段仍会保留。',
  RECEIPT_UNKNOWN: '方舟尚未返回有效回执。请先核对方舟用量，重新录制可能重复计费。',
};

const hint = computed(() => {
  if (recording.value) {
    if (paused.value || retry.value)
      return restart.value ? '请先取消任务，再返回制作台核对剧本和音色。' : '继续前，请核对要新录、下载和沿用的片段。';
    if (queued.value) return '轮到本集后会按已确认的范围制作。你可以先处理其他剧集。';
    return '可转入后台，随时在任务中心查看进度。暂停或取消后，已提交的请求仍可能计费。';
  }
  if (restart.value) return '取消不会删除本集原稿和已有的完整剧本。';
  if (props.task.directed && (paused.value || retry.value))
    return '只继续处理未完成的片段，重新请求分析和复核可能再次计费。';
  if (props.task.directed && running.value)
    return '后台运行时可在任务中心查看进度。暂停或取消后，已提交的请求仍可能计费。';
  if (paused.value) return '进度已保留，可在任务中心继续。';
  if (retry.value) return '请先处理上面的问题。';
  return '可以继续处理其他集，右下角可查看进度，完成后会提醒你。';
});

const heading = computed(() => {
  if (stopping.value) return '正在停止';
  if (retry.value) return '任务需要处理';
  if (paused.value) return '任务已暂停';
  if (queued.value) return prepare.value ? '等待制作剧本' : '等待制作音频';
  if (recording.value) {
    const { phase, ordinal } = recording.value;
    if (phase === 'merging') return '正在合成整集';
    if (phase === 'waiting') return '正在核对录制范围';
    return (phase === 'download' ? '正在下载' : '正在录制') + (ordinal ? '第 ' + ordinal + ' 段' : '本集音频');
  }
  return prepare.value ? '正在制作本集剧本' : '正在模拟整集制作';
});

const detail = computed(() => {
  if (stopping.value) return '正在保存当前进度';
  if (diagnostic.value) return recordingError(diagnostic.value);
  if ((retry.value || paused.value) && props.task.reason && FAILURE[props.task.reason])
    return FAILURE[props.task.reason];
  if (retry.value) {
    if (props.task.reason === 'VOICE_CHANGED') return '角色或音色已变化，请重新核对。';
    if (props.task.reason === 'SOURCE_CHANGED') return '原稿已变化，请取消后重新分析';
    return '本地处理失败，请检查磁盘后重试';
  }
  if (queued.value) {
    const queue = jobs.tasks.filter((task) => task.mode === props.task.mode && task.status === 'queued');
    return '当前排在第 ' + (queue.indexOf(props.task) + 1) + ' 位，轮到本集时自动开始';
  }
  if (paused.value) return recording.value ? '等待你确认剩余范围' : '继续后将从当前进度恢复';
  if (recording.value) {
    switch (recording.value.phase) {
      case 'recording':
        return '等待方舟返回音频';
      case 'download':
        return '正在取回并校验音频';
      case 'merging':
        return '按剧本顺序拼接并检查成片';
      case 'waiting':
        return '核对剧本、音色和可用录音';
    }
  }
  if (props.task.directed) return props.task.lineCount ? '正在分析并独立复核下一段' : '正在处理第一段原稿';
  if (!prepare.value) return '仅演示制作流程，不生成音频';
  return props.task.lineCount ? '已整理 ' + props.task.lineCount + ' 句旁白与对白' : '正在分析原稿';
});

const handleConfigure = (): void => {
  settings.settingsTab = recording.value && !props.needsModel ? 'speech' : 'models';
  settings.isSettingsOpen = true;
};

// 只对有真实起始时间的阶段计时，计时不影响进度百分比。
watch(
  () => activity.value?.since ?? waitingForAudio.value,
  (since, _, onCleanup) => {
    if (!since || typeof window === 'undefined') {
      elapsed.value = 0;
      return;
    }
    const tick = () => {
      elapsed.value = Math.max(0, Math.floor((Date.now() - since) / 1000));
    };
    tick();
    const timer = setInterval(tick, 1000);
    onCleanup(() => clearInterval(timer));
  },
  { immediate: true }
);

// 收起动画期间恰好完成时，仍执行用户已经选择的返回操作。
watch(
  () => props.task.status,
  (status) => {
    if (leaving.value && status === 'done') emits('background');
  },
  { flush: 'sync' }
);

const handleBackground = async (): Promise<void> => {
  if (leaving.value) return;
  leaving.value = true;
  const node = orb.value;
  if (
    node &&
    !document.hidden &&
    !paused.value &&
    !retry.value &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    const rect = node.getBoundingClientRect();
    const x = innerWidth - Math.min(jobs.dock.right, innerWidth - 64) - 26 - rect.left - rect.width / 2;
    const y = innerHeight - Math.min(jobs.dock.bottom, innerHeight - 98) - 26 - rect.top - rect.height / 2;
    await node
      .animate(
        [{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) scale(${30 / rect.width})`, opacity: 0.12 }],
        { duration: 360, easing: 'cubic-bezier(.5,0,.35,1)', fill: 'forwards' }
      )
      .finished.catch(() => undefined);
  }
  if (orb.value) emits('background');
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
