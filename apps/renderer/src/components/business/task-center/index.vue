<template>
  <aside
    v-if="rows.length"
    class="task-center"
    :class="{ 'task-center--compact': props.compact, 'task-center--moving': dragging }"
    :style="
      props.compact ? undefined : { '--dock-right': jobs.dock.right + 'px', '--dock-bottom': jobs.dock.bottom + 'px' }
    "
    :data-below="!props.compact && jobs.dock.bottom > (viewportHeight - 86) / 2"
    aria-label="后台任务"
  >
    <button v-if="notice" class="task-center__notice" type="button" @click="handleAction(notice.task)">
      <base-icon icon="CircleCheck" />
      <span role="status">
        <span :title="notice.title">{{ notice.task.delivery?.filename ?? notice.title }}</span>
        <strong>{{ noticeLabel(notice.task) }}</strong>
      </span>
      {{ notice.action }}<base-icon icon="ArrowRight" :size="14" />
    </button>
    <button
      type="button"
      class="task-center__trigger"
      @pointerdown="handleStart"
      @pointermove="handleMove"
      @lostpointercapture="handleRelease"
      @click="handleTrigger"
      :popovertarget="panelId"
      aria-label="任务中心"
      :title="props.compact ? '任务中心' : '任务中心 · 拖动调整位置'"
    >
      <template v-if="props.compact"><base-icon icon="List" :size="15" />后台任务</template>
      <svg
        v-else
        class="task-center__glyph"
        viewBox="0 0 32 32"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M11 6H8a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h16a3 3 0 0 0 3-3V9a3 3 0 0 0-3-3h-3" />
        <rect x="11" y="3" width="10" height="6" rx="2.5" />
        <path d="m9.5 15 1.7 1.7 3-3.6M17.5 15h5M10 22h1" />
        <path :class="{ 'task-center__writing': running }" d="M14.5 22h8" />
      </svg>
      <span class="task-center__badge" :data-paused="pending && !running">
        <template v-if="pending">{{ pending }}</template>
        <base-icon v-else icon="Check" :size="13" />
      </span>
    </button>
    <section :id="panelId" ref="panel" class="base-layer task-center__panel" popover="auto" aria-label="任务列表">
      <header class="task-center__row">
        <strong>任务中心</strong>
        <span>{{ pending ? pending + ' 项未完成' : '全部完成' }}</span>
        <base-button variant="icon" size="sm" icon="X" aria-label="关闭任务列表" @click="panel?.hidePopover()" />
      </header>
      <base-scrollbar class="task-center__list" aria-label="后台任务列表">
        <article
          v-for="{ task, title, action, previous } in rows"
          :key="task.id ?? task.dramaId + '/' + task.episodeId"
          class="task-center__item"
          :data-paused="['paused', 'failed', 'blocked'].includes(task.status)"
        >
          <div class="task-center__row">
            <base-icon :icon="taskIcons[task.mode]" />
            <strong>{{ taskLabel(task) }}{{ previous ? ' · 旧版' : '' }}</strong>
            <span>{{
              task.status === 'running' && task.recording ? phases[task.recording.phase] : labels[task.status]
            }}</span>
            <b v-if="task.recording">{{ task.recording.completed }} / {{ task.recording.total }} 段</b>
            <b v-else-if="task.directed && task.status === 'running' && !task.lineCount">分析中</b>
            <b v-else-if="task.status === 'running' || task.status === 'paused'">{{ task.progress }}%</b>
            <base-icon v-else :icon="task.status === 'done' ? 'CircleCheck' : 'Clock3'" />
          </div>
          <button type="button" class="task-center__title" :title="title" @click="handleView(task)">{{ title }}</button>
          <template v-if="task.delivery">
            <span class="task-center__filename" :title="task.delivery.filename">{{ task.delivery.filename }}</span>
            <p v-if="task.status === 'failed'" class="task-center__issue">{{ jobs.exportFailure(task.reason) }}</p>
          </template>
          <p
            v-if="task.recording?.diagnostic && (task.status === 'failed' || task.status === 'blocked')"
            class="task-center__issue"
          >
            {{ recordingError(task.recording.diagnostic) }}
          </p>
          <progress
            v-if="task.status === 'running' || task.status === 'paused'"
            :aria-label="title"
            :max="task.recording?.total ?? 100"
            :value="
              task.recording?.completed ??
              (task.directed && task.status === 'running' && !task.lineCount ? undefined : task.progress)
            "
          ></progress>
          <div class="task-center__row">
            <template v-if="task.delivery">
              <base-button
                v-if="task.status !== 'done' && task.status !== 'stopping'"
                variant="ghost"
                size="sm"
                @click="jobs.remove(task)"
                >{{ task.status === 'failed' ? '移除记录' : '取消导出' }}</base-button
              >
            </template>
            <template v-else-if="task.status !== 'done'">
              <base-button
                v-if="
                  (!task.directed && !task.recording) ||
                  task.status === 'running' ||
                  task.status === 'queued' ||
                  task.status === 'stopping'
                "
                variant="ghost"
                size="sm"
                :icon="task.status === 'paused' ? 'Play' : 'Pause'"
                :disabled="task.status === 'stopping'"
                @click="jobs.togglePause(task)"
              >
                {{
                  task.status === 'failed' || task.status === 'blocked'
                    ? '重试'
                    : task.status === 'paused'
                      ? '继续'
                      : '暂停'
                }}
              </base-button>
              <base-button v-if="task.status !== 'stopping'" variant="ghost" size="sm" @click="jobs.remove(task)"
                >取消</base-button
              >
            </template>
            <button
              type="button"
              class="task-center__open"
              :disabled="!!task.delivery && jobs.choosingExport"
              @click="handleAction(task)"
            >
              {{ action }} <base-icon icon="ArrowRight" :size="14" />
            </button>
          </div>
        </article>
      </base-scrollbar>
      <footer class="task-center__row">
        <span>清除记录不影响作品</span>
        <base-button v-if="pending < rows.length" variant="ghost" size="sm" @click="jobs.clearCompleted"
          >清除已完成</base-button
        >
      </footer>
    </section>
  </aside>
</template>

<script setup lang="ts">
import { useStudioStore, useStudioTasksStore } from '@/stores';
import { episodeAction, recordingError } from '@/utils';
import type { EpisodeTask } from '@/types';

/**
 * 制作台用标题栏入口，主布局用可拖动的任务图标。
 */
interface Props {
  /**
   * 标题栏保留本集的后台导出，编导与录制进度在当前制作台里显示。
   */
  compact?: boolean;
}

const props = defineProps<Props>();
const route = useRoute();
const router = useRouter();
const labels = {
  stopping: '停止中',
  failed: '失败',
  blocked: '需处理',
  queued: '排队中',
  running: '进行中',
  paused: '已暂停',
  done: '已完成',
};
const phases = { waiting: '核对中', recording: '录制中', download: '下载中', merging: '合成中' };
const taskIcons = { prepare: 'FileText', record: 'AudioLines', export: 'FolderOutput' } as const;
const order = { stopping: 0, failed: 1, blocked: 1, running: 0, queued: 1, paused: 2, done: 3 };
const studio = useStudioStore();
const jobs = useStudioTasksStore();
const panelId = useId();
const panel = useTemplateRef<HTMLElement>('panel');

// 上半屏向下展开，避免任务列表和提醒遮住入口。
const viewportHeight = ref(0);
const handleResize = (): void => {
  viewportHeight.value = window.innerHeight;
};
onMounted(() => {
  if (props.compact) return;
  handleResize();
  window.addEventListener('resize', handleResize);
});
const dragging = ref(false);
let pointer: { id: number; x: number; y: number; right: number; bottom: number } | undefined;
let moved = false;

const handleStart = (event: PointerEvent): void => {
  if (props.compact || !event.isPrimary || event.button !== 0) return;
  const button = event.currentTarget as HTMLButtonElement;
  const rect = button.getBoundingClientRect();
  moved = false;
  pointer = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    right: innerWidth - rect.right,
    bottom: innerHeight - rect.bottom,
  };
  button.setPointerCapture(event.pointerId);
};

const handleMove = (event: PointerEvent): void => {
  if (!pointer || event.pointerId !== pointer.id) return;
  const dx = event.clientX - pointer.x;
  const dy = event.clientY - pointer.y;
  if (!moved && Math.hypot(dx, dy) < 5) return;
  if (!moved) {
    panel.value?.hidePopover();
    moved = true;
    dragging.value = true;
  }
  jobs.dock = {
    right: Math.max(12, Math.min(innerWidth - 64, pointer.right - dx)),
    bottom: Math.max(12, Math.min(innerHeight - 98, pointer.bottom - dy)),
  };
};

const handleRelease = (event: PointerEvent): void => {
  if (pointer?.id !== event.pointerId) return;
  pointer = undefined;
  dragging.value = false;
};

const handleTrigger = (event: MouseEvent): void => {
  // 拖拽结束浏览器仍会派发 click，键盘触发的按钮始终可打开。
  if (moved && event.detail) {
    event.preventDefault();
    return;
  }
  jobs.notice = undefined;
};

const taskLabel = (task: EpisodeTask): string => {
  if (task.mode === 'export') return '成品导出';
  if (task.mode === 'prepare') return task.directed ? 'AI 编导' : '本地分句';
  return task.recording ? '整集制作' : '模拟整集制作';
};

const noticeLabel = (task: EpisodeTask): string => {
  if (task.mode === 'export') return '成品已导出';
  if (task.mode === 'prepare') return '剧本已就绪';
  return task.recording?.master ? '整集已完成' : '制作演示已完成';
};

const canRetryExport = (task: EpisodeTask): boolean =>
  task.status === 'failed' &&
  !!task.delivery &&
  task.delivery.masterId === studio.masterFor(task.dramaId, task.episodeId)?.id;

const rows = computed(() =>
  jobs.tasks
    .flatMap((task, index) => {
      if (
        props.compact &&
        task.mode !== 'export' &&
        task.dramaId === route.params.dramaId &&
        task.episodeId === route.params.episodeId
      )
        return [];
      const drama = studio.dramas.find((item) => item.id === task.dramaId);
      const episode = drama?.episodes.find((item) => item.id === task.episodeId);
      if (!drama || !episode) return [];
      const master = studio.masterFor(drama.id, episode.id);
      const title = drama.dramaTitle + ' · ' + episode.episodeTitle;
      if (task.delivery) {
        const previous = task.delivery.masterId !== master?.id;
        const action = task.status === 'done' ? '打开所在目录' : canRetryExport(task) ? '重新选位置' : '查看本集';
        return [{ task, title, action, previous, index }];
      }
      if (task.recording && task.status === 'done' && (!master || master.id !== task.recording.master?.id)) return [];
      const action =
        task.reason === 'RECEIPT_UNKNOWN'
          ? '核对费用'
          : (task.directed || task.recording) && ['paused', 'failed', 'blocked'].includes(task.status)
            ? '查看并处理'
            : episodeAction(studio.stageFor(drama.id, episode.id), task, !!master);
      return [{ task, title, action, previous: false, index }];
    })
    // 进行中的任务按排队顺序，已完成区优先展示最近导出的文件。
    .sort((a, b) => order[a.task.status] - order[b.task.status] || (a.task.status === 'done' ? b.index - a.index : 0))
);
const pending = computed(() => rows.value.filter(({ task }) => task.status !== 'done').length);
const running = computed(() => rows.value.some(({ task }) => task.status === 'running'));

const notice = computed(() => rows.value.find(({ task }) => toRaw(task) === toRaw(jobs.notice)));

watch(
  () => jobs.notice,
  (task, _, onCleanup) => {
    if (!task) return;
    if (!notice.value || panel.value?.matches(':popover-open')) {
      jobs.notice = undefined;
      return;
    }
    const timer = setTimeout(() => {
      jobs.notice = undefined;
    }, 5500);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  if (notice.value) jobs.notice = undefined;
});

const handleView = ({ dramaId, episodeId }: EpisodeTask): void => {
  jobs.notice = undefined;
  panel.value?.hidePopover();
  if (route.params.dramaId === dramaId && route.params.episodeId === episodeId) return;
  void router.push({ name: 'episode', params: { dramaId, episodeId }, query: { from: 'drama' } });
};

const handleAction = (task: EpisodeTask): void => {
  if (!task.delivery || (task.status !== 'done' && !canRetryExport(task))) return handleView(task);
  jobs.notice = undefined;
  panel.value?.hidePopover();
  if (task.status === 'done') void jobs.revealExport(task);
  else void jobs.exportMaster(task.delivery.masterId);
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
