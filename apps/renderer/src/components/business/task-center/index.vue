<template>
  <aside
    v-if="rows.length"
    class="task-center"
    :class="{ 'task-center--compact': props.compact }"
    aria-label="后台任务"
  >
    <button v-if="notice" class="task-center__notice" type="button" @click="handleView(notice.task)">
      <base-icon icon="CircleCheck" />
      <span role="status">
        <span :title="notice.title">{{ notice.title }}</span>
        <strong>{{ notice.task.mode === 'prepare' ? '剧本已就绪' : '制作演示已完成' }}</strong>
      </span>
      {{ notice.action }}<base-icon icon="ArrowRight" :size="14" />
    </button>
    <button
      type="button"
      class="task-center__trigger"
      @click="jobs.notice = undefined"
      :popovertarget="panelId"
      aria-label="任务中心"
      title="任务中心"
    >
      <template v-if="props.compact"><base-icon icon="List" :size="15" />后台任务</template>
      <base-crystal-loading v-else :canvas-size="54" :animated="running" aria-hidden="true">
        <template #fallback><base-icon icon="AudioLines" :size="22" /></template>
      </base-crystal-loading>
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
          v-for="{ task, title, action } in rows"
          :key="task.dramaId + '/' + task.episodeId"
          class="task-center__item"
          :data-paused="task.status === 'paused'"
        >
          <div class="task-center__row">
            <base-icon :icon="task.mode === 'prepare' ? 'FileText' : 'AudioLines'" />
            <strong>{{ task.mode === 'prepare' ? '分析原稿' : '模拟整集制作' }}</strong>
            <span>{{ labels[task.status] }}</span>
            <b v-if="task.status === 'running' || task.status === 'paused'">{{ task.progress }}%</b>
            <base-icon v-else :icon="task.status === 'done' ? 'CircleCheck' : 'Clock3'" />
          </div>
          <button type="button" class="task-center__title" :title="title" @click="handleView(task)">{{ title }}</button>
          <progress
            v-if="task.status === 'running' || task.status === 'paused'"
            :aria-label="title"
            max="100"
            :value="task.progress"
          ></progress>
          <div class="task-center__row">
            <template v-if="task.status !== 'done'">
              <base-button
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
            <button type="button" class="task-center__open" @click="handleView(task)">
              {{ action }} <base-icon icon="ArrowRight" :size="14" />
            </button>
          </div>
        </article>
      </base-scrollbar>
      <footer class="task-center__row">
        <span>本地演示 · 清除记录不影响作品</span>
        <base-button v-if="pending < rows.length" variant="ghost" size="sm" @click="jobs.clearCompleted"
          >清除已完成</base-button
        >
      </footer>
    </section>
  </aside>
</template>

<script setup lang="ts">
import { useStudioStore, useStudioTasksStore } from '@/stores';
import { episodeAction } from '@/utils';
import type { EpisodeTask } from '@/types';

/**
 * 制作台用标题栏入口，主布局用右下角悬浮球。
 */
interface Props {
  /**
   * 标题栏只列出其他集的任务。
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
const order = { stopping: 0, failed: 1, blocked: 1, running: 0, queued: 1, paused: 2, done: 3 };
const studio = useStudioStore();
const jobs = useStudioTasksStore();
const panelId = useId();
const panel = useTemplateRef<HTMLElement>('panel');

const rows = computed(() =>
  jobs.tasks
    .flatMap((task) => {
      if (props.compact && task.dramaId === route.params.dramaId && task.episodeId === route.params.episodeId)
        return [];
      const drama = studio.dramas.find((item) => item.id === task.dramaId);
      const episode = drama?.episodes.find((item) => item.id === task.episodeId);
      if (!drama || !episode) return [];
      const action = episodeAction(studio.stageFor(drama.id, episode.id), task);
      return [{ task, title: drama.dramaTitle + ' · ' + episode.episodeTitle, action }];
    })
    .sort((a, b) => order[a.task.status] - order[b.task.status])
);
const pending = computed(() => rows.value.filter(({ task }) => task.status !== 'done').length);
const running = computed(() => rows.value.some(({ task }) => task.status === 'running'));

const notice = computed(() => rows.value.find(({ task }) => task === jobs.notice));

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
  if (notice.value) jobs.notice = undefined;
});

const handleView = ({ dramaId, episodeId }: EpisodeTask): void => {
  jobs.notice = undefined;
  panel.value?.hidePopover();
  void router.push({ name: 'episode', params: { dramaId, episodeId }, query: { from: 'drama' } });
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
