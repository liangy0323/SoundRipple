<template>
  <base-scrollbar v-if="rows.length" aria-label="剧集列表">
    <ul class="episode-list" :class="{ 'episode-list--tasks': jobs.tasks.length }">
      <li
        v-for="{ episode, number, title, excerpt, stage, task, recent, master, delivery } in rows"
        :key="episode.id"
        v-memo="[
          episode,
          number,
          stage,
          task?.status,
          task?.progress,
          task?.lineCount,
          task?.recording,
          recent,
          master,
          delivery?.status,
        ]"
      >
        <button class="episode-list__row" type="button" :data-recent="recent" @click="emits('open', episode.id)">
          <span class="episode-list__number"
            >第 <b>{{ String(number).padStart(2, '0') }}</b> 集</span
          >
          <span class="episode-list__copy">
            <span class="episode-list__title">
              <strong :title="episode.episodeTitle">{{ title }}</strong>
              <small v-if="recent">最近编辑</small>
            </span>
            <span v-if="excerpt" class="episode-list__excerpt">{{ excerpt }}</span>
          </span>
          <span v-if="task?.status === 'queued'" class="episode-list__state">排队中</span>
          <span v-else-if="task?.status === 'failed' || task?.status === 'blocked'" class="episode-list__state"
            >需处理</span
          >
          <span v-else-if="task?.status === 'stopping'" class="episode-list__state">停止中</span>
          <span v-else-if="task?.directed && task.status === 'running' && !task.lineCount" class="episode-list__state"
            >分析中</span
          >
          <span v-else-if="task" class="episode-list__progress" :data-paused="task.status === 'paused'">
            {{ task.status === 'paused' ? '已暂停' : task.recording?.phase === 'merging' ? '合成中' : '制作中' }} ·
            {{ task.recording ? task.recording.completed + '/' + task.recording.total + ' 段' : task.progress + '%' }}
            <progress
              :value="task.recording?.completed ?? task.progress"
              :max="task.recording?.total ?? 100"
              :aria-label="episode.episodeTitle"
            ></progress>
          </span>
          <span v-else class="episode-list__state" :data-stage="stage">
            {{ stage === 'source' ? '未开始' : stage === 'done' ? '已完成' : '制作中' }}
          </span>
          <span class="episode-list__action"
            >{{
              !task && delivery && delivery.status !== 'failed'
                ? '导出中 · 查看进度'
                : episodeAction(stage, task, !!master)
            }}<base-icon icon="ArrowRight" :size="15"
          /></span>
        </button>
      </li>
    </ul>
  </base-scrollbar>
  <sound-empty v-else class="page__empty" title="没有找到匹配的剧集" :size="144">
    <base-button variant="ghost" @click="emits('reset')">查看全部剧集</base-button>
  </sound-empty>
</template>

<script setup lang="ts">
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import { useStudioStore, useStudioTasksStore } from '@/stores';
import { episodeAction } from '@/utils';
import type { Drama } from '@/types';

/**
 * 按作品展示单集，搜索和排序仅影响当前列表。
 */
interface Props {
  /**
   * 已选作品及其按集序排列的剧集。
   */
  drama: Drama;
  /**
   * 工具栏提供的集数或标题查询。
   */
  keyword: string;
  /**
   * 倒序展示时仍沿用原集号。
   */
  descending: boolean;
}

const props = defineProps<Props>();

/**
 * 以稳定标识进入单集，不依赖筛选后的行号。
 */
interface Emits {
  /**
   * 进入本集当前制作步骤或查看任务进度。
   */
  open: [id: string];
  /**
   * 清空搜索条件。
   */
  reset: [];
}

const emits = defineEmits<Emits>();
const studio = useStudioStore();
const jobs = useStudioTasksStore();

// 先确定原始集号与制作状态，再进行筛选和排序。长原稿只截取开头作为预览。
const episodes = computed(() =>
  props.drama.episodes.map((episode, index) => {
    const master = studio.masterFor(props.drama.id, episode.id);
    return {
      episode,
      number: index + 1,
      title: episode.episodeTitle.replace(/^第[零〇一二三四五六七八九十百千万两\d]+集(?:\s*·\s*|$)/u, '') || '未命名',
      excerpt: episode.script?.slice(0, 96).split(/\r?\n/, 1)[0].trim(),
      stage: studio.stageFor(props.drama.id, episode.id),
      master,
      delivery: master && jobs.exportFor(master.id),
      task: jobs.activeFor(props.drama.id, episode.id),
      recent: episode.id === props.drama.latestId,
    };
  })
);

const rows = computed(() => {
  const query = props.keyword.trim().toLowerCase();
  const target = query.match(/^(?:第)?(\d+)集?$/)?.[1];
  const items = episodes.value.filter(({ episode, number }) =>
    target ? number === Number(target) : episode.episodeTitle.toLowerCase().includes(query)
  );
  return props.descending ? items.reverse() : items;
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
