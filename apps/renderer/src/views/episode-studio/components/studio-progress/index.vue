<template>
  <section class="studio-progress" aria-label="本集任务进度">
    <div class="studio-progress__body">
      <div ref="orb" class="studio-progress__orb" aria-hidden="true">
        <base-crystal-loading v-if="running" :canvas-size="220" />
        <span v-else class="studio-progress__mark"><base-icon :icon="queued ? 'Clock3' : 'Pause'" :size="34" /></span>
      </div>
      <h1 aria-live="polite">{{ heading }}</h1>
      <p class="studio-progress__title" :title="props.title">{{ props.title }}</p>
      <div class="studio-progress__card">
        <header>
          <base-icon :icon="prepare ? 'Sparkles' : 'AudioLines'" :size="17" />
          <strong>{{ prepare ? 'AI 编导 · 制作剧本' : '整集音频制作' }}</strong>
          <small>本地演示</small>
          <b>{{ queued ? '排队中' : props.task.progress + '%' }}</b>
        </header>
        <progress v-if="!queued" :value="props.task.progress" max="100" :aria-label="heading"></progress>
        <footer>
          <span>{{ detail }}</span>
          <span v-if="prepare">原稿 {{ props.count.toLocaleString() }} 字</span>
        </footer>
      </div>
      <div class="studio-progress__actions">
        <base-button variant="ghost" :disabled="leaving || stopping" @click="emits('cancel')">取消任务</base-button>
        <base-button
          :icon="paused ? 'Play' : 'Pause'"
          :disabled="leaving || stopping"
          @click="jobs.togglePause(props.task)"
        >
          {{ retry ? '重试' : paused ? '继续' : '暂停' }}
        </base-button>
        <base-button
          variant="primary"
          :icon="paused ? 'ArrowLeft' : 'Minimize2'"
          :disabled="leaving"
          @click="handleBackground"
        >
          {{ paused ? '返回作品' : '后台运行' }}
        </base-button>
      </div>
      <p class="studio-progress__hint">
        {{ paused ? '进度已保留，可在任务中心继续。' : '可以继续处理其他集，右下角可查看进度，完成后会提醒你。' }}
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useStudioTasksStore } from '@/stores';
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
   * 丢弃当前演示进度，回到提交前的步骤。
   */
  cancel: [];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const jobs = useStudioTasksStore();
const orb = useTemplateRef<HTMLElement>('orb');
const leaving = ref(false);
const prepare = computed(() => props.task.mode === 'prepare');
const running = computed(() => props.task.status === 'running');
const queued = computed(() => props.task.status === 'queued');
const paused = computed(() => props.task.status === 'paused');

const stopping = computed(() => props.task.status === 'stopping');
const retry = computed(() => props.task.status === 'failed' || props.task.status === 'blocked');
const heading = computed(() => {
  if (stopping.value) return '正在停止';
  if (retry.value) return '任务需要处理';
  if (paused.value) return '任务已暂停';
  if (queued.value) return prepare.value ? '等待制作剧本' : '等待制作音频';
  return prepare.value ? '正在制作本集剧本' : '正在模拟整集制作';
});

const detail = computed(() => {
  if (stopping.value) return '正在保存当前进度';
  if (retry.value) {
    if (props.task.reason === 'VOICE_CHANGED') return '角色选声已变更，请取消后重新校对';
    if (props.task.reason === 'SOURCE_CHANGED') return '原稿已变化，请取消后重新分析';
    if (props.task.reason === 'RECEIPT_UNKNOWN') return '请求结果待核对，已停止派发';
    return '本地处理失败，请检查磁盘后重试';
  }
  if (queued.value) {
    const queue = jobs.tasks.filter((task) => task.mode === props.task.mode && task.status === 'queued');
    return '当前排在第 ' + (queue.indexOf(props.task) + 1) + ' 位，轮到本集时自动开始';
  }
  if (paused.value) return '继续后将从当前进度恢复';
  if (!prepare.value) return '仅演示制作流程，不生成音频';
  return props.task.lineCount ? '已整理 ' + props.task.lineCount + ' 句旁白与对白' : '正在分析原稿';
});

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
  if (node && !document.hidden && !paused.value && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const rect = node.getBoundingClientRect();
    const x = innerWidth - 51 - rect.left - rect.width / 2;
    const y = innerHeight - 51 - rect.top - rect.height / 2;
    await node
      .animate(
        [{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) scale(${54 / rect.width})`, opacity: 0.6 }],
        { duration: 360, easing: 'cubic-bezier(.5,0,.35,1)', fill: 'forwards' }
      )
      .finished.catch(() => undefined);
  }
  if (orb.value) emits('background');
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
