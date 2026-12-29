<template>
  <studio-progress
    v-if="task"
    :task="task"
    :count="count"
    :title="props.drama.dramaTitle + ' · ' + props.episode.episodeTitle"
    @background="emits('background')"
    @cancel="handleCancel"
  />
  <div v-else ref="desk" class="studio-desk">
    <section class="studio-editor" aria-label="单集制作">
      <header class="studio-editor__head">
        <h1>{{ labels[stage] }}</h1>
        <small v-if="stage === 'source'">{{ count }} 字</small>
        <div class="studio-editor__tools">
          <template v-if="stage !== 'source'">
            <base-button
              variant="icon"
              size="sm"
              icon="Undo2"
              :disabled="!session.previous || busy !== undefined"
              aria-label="撤销校对"
              title="撤销校对"
              @click="handleUndo"
            />
            <base-button variant="ghost" size="sm" icon="BookOpen" @click="original = true">原稿对照</base-button>
            <base-button
              v-if="stage !== 'cast'"
              variant="ghost"
              size="sm"
              icon="UsersRound"
              :disabled="busy !== undefined"
              @click="session.stage = 'cast'"
              >角色配音</base-button
            >
          </template>
          <base-button
            v-if="collapsed"
            variant="icon"
            size="sm"
            icon="PanelRightOpen"
            aria-label="展开 AI 编导"
            @click="collapsed = false"
          />
        </div>
      </header>
      <div v-if="stage === 'source'" class="studio-editor__source">
        <novel-cover class="studio-editor__cover" :cover="props.drama.cover" :title="props.drama.dramaTitle" />
        <div>
          <small>{{ props.drama.dramaTitle }}</small>
          <h2>{{ props.episode.episodeTitle }}</h2>
        </div>
      </div>
      <textarea
        v-if="stage === 'source'"
        id="episode-script"
        class="studio-editor__script"
        aria-label="本集原稿"
        placeholder="在这里输入或粘贴本集原稿…"
        :value="props.episode.script ?? ''"
        :readonly="busy !== undefined"
        @input="handleScript(($event.target as HTMLTextAreaElement).value)"
      />
      <speaker-cast v-else-if="stage === 'cast'" :drama="props.drama" :speakers="speakers" :lines="session.lines" />
      <line-review
        v-else
        v-model="selected"
        :inert="busy !== undefined"
        :source="props.episode.script ?? ''"
        :lines="session.lines"
        :speakers="speakers"
        @assign="handleAssign"
        @change="handleChange"
      />
      <div v-if="stage === 'done'" class="studio-editor__player">
        <base-button
          variant="icon"
          :icon="playing ? 'Pause' : 'Play'"
          :aria-label="playing ? '暂停演示' : '播放演示'"
          @click="handlePlay"
        />
        <span>整集 · 无声演示</span>
        <progress :value="playhead" :max="100"></progress>
      </div>
      <footer class="studio-editor__footer">
        <span class="studio-editor__status" :class="{ 'studio-editor__status--warning': blocked }">
          <base-icon :icon="blocked ? 'CircleAlert' : stage === 'source' ? 'Info' : 'CircleCheck'" />
          {{ status }}
        </span>
        <base-button
          v-if="stage === 'produce' || stage === 'done'"
          variant="ghost"
          size="sm"
          @click="session.stage = 'review'"
          >重新校对</base-button
        >
        <base-button
          v-if="stage === 'review' && missing.length"
          variant="primary"
          icon="UsersRound"
          @click="session.stage = 'cast'"
          >补选音色</base-button
        >
        <base-button
          v-else
          variant="primary"
          :disabled="blocked"
          :icon="stage === 'source' ? 'Sparkles' : stage === 'done' ? 'ArrowDownToLine' : 'Check'"
          @click="handleAction"
          >{{ actions[stage] }}</base-button
        >
        <base-render-button v-if="stage === 'produce'" :label="actions[stage]" @click="handleAction" />
      </footer>
    </section>
    <div
      v-if="!collapsed"
      class="studio-desk__divider"
      role="separator"
      tabindex="0"
      aria-label="调整 AI 编导宽度"
      aria-orientation="vertical"
      @pointerdown="handleCapture"
      @pointermove="handleResize"
      @keydown.left.prevent="width += 20"
      @keydown.right.prevent="width = Math.max(320, width - 20)"
      @dblclick="width = 390"
    ></div>
    <studio-agent
      v-show="!collapsed"
      class="studio-desk__agent"
      :style="{ '--agent-width': width + 'px' }"
      :source="stage === 'source'"
      :intro="intros[stage]"
      :guide="guide"
      :messages="session.messages"
      :selected="selected.length"
      :busy="busy !== undefined"
      @close="collapsed = true"
      @clear="selected = []"
      @command="handleCommand"
    />
    <base-dialog v-model="original" title="原稿对照" class="studio-desk__original">
      <div class="studio-desk__text">{{ props.episode.script }}</div>
    </base-dialog>
    <production-preview
      v-if="confirming"
      v-model="confirming"
      :session="session"
      :speakers="speakers"
      @start="handleStart"
    />
    <base-dialog v-model="exporting" title="导出成品">
      <div class="studio-desk__export">
        <strong>{{ props.episode.episodeTitle }}</strong>
        <p>本次完成的是制作流程演示，尚无音频文件。可以保存校对后的演绎稿，供后续配音核对。</p>
      </div>
      <template #footer>
        <base-button @click="exporting = false">返回</base-button>
        <base-button variant="primary" icon="ArrowDownToLine" @click="handleDownload">导出演绎稿 TXT</base-button>
      </template>
    </base-dialog>
  </div>
</template>

<script setup lang="ts">
import StudioProgress from '../studio-progress/index.vue';
import NovelCover from '@/components/business/novel-cover/index.vue';
import StudioAgent from '../studio-agent/index.vue';
import LineReview from '../line-review/index.vue';
import SpeakerCast from '../speaker-cast/index.vue';
import ProductionPreview from '../production-preview/index.vue';
import { useEpisodeStudio } from '../../composables/use-episode-studio';
import type { Drama, DramaEpisode } from '@/types';

/**
 * 通过路由按单集重建工作区，恢复已保留的校对结果。
 */
interface Props {
  /**
   * 作品选角与封面来源。
   */
  drama: Drama;
  /**
   * 当前集原稿。
   */
  episode: DramaEpisode;
}

const props = defineProps<Props>();

/**
 * 让独立制作页负责返回作品。
 */
interface Emits {
  /**
   * 将当前任务收进任务中心。
   */
  background: [];
}

const emits = defineEmits<Emits>();
const {
  session,
  selected,
  busy,
  task,
  confirming,
  speakers,
  issues,
  missing,
  handleScript,
  handleNext,
  handleAssign,
  handleChange,
  handleUndo,
  handleCommand,
  handleStart,
  handleCancel,
} = useEpisodeStudio(props);
const labels = {
  source: '原稿确认',
  cast: '角色配音',
  review: '台词校对',
  produce: '音频制作',
  done: '成品导出',
};
const actions = {
  source: '确认并分析原稿',
  cast: '进入台词校对',
  review: '确认台词归属',
  produce: '制作整集',
  done: '导出成品',
};
const intros = {
  source: '从这份原稿开始',
  cast: '核对本集的声音',
  review: '谁在说这句话？',
  produce: '准备制作整集',
  done: '制作演示已完成',
};
const desk = useTemplateRef<HTMLDivElement>('desk');
const width = ref(390);
const collapsed = ref(false);
const original = ref(false);
const exporting = ref(false);
const playing = ref(false);
const playhead = ref(0);
let timer: ReturnType<typeof setInterval> | undefined;

const stage = computed(() => session.stage);
const count = computed(() => (props.episode.script ?? '').replace(/\s/g, '').length);
const blocked = computed(() => {
  if (stage.value === 'source') return !count.value;
  if (stage.value === 'cast') return !!missing.value.length;
  return !!issues.value || !!missing.value.length;
});
const status = computed(() => {
  if (stage.value === 'source') return '确认后将保留原稿，单独生成演绎稿';
  if (missing.value.length) return '请为' + missing.value.join('、') + '选择音色';
  if (stage.value === 'cast') return '已分为 ' + session.lines.length + ' 句，下一步核对说话人';
  if (issues.value) return '还有 ' + issues.value + ' 句需要指定说话人';
  if (stage.value === 'review') return '请核对全部台词及旁白归属';
  if (stage.value === 'produce') return '已确认台词归属 · 全集 ' + session.lines.length + ' 句';
  return '整集制作演示完成';
});
const guide = computed(() => {
  if (stage.value === 'source') return '先在左侧核对文字。我会按原文整理旁白和对白，把无法判断的说话人留给你确认。';
  if (stage.value === 'cast')
    return '本集共 ' + session.lines.length + ' 句。请为旁白和出场人物选好音色，缺少的角色可以在这里添加。';
  if (selected.value.length)
    return '选中了 ' + selected.value.length + ' 句。输入「改为旁白」或「改为角色名」即可批量改派。';
  if (stage.value === 'review')
    return '点台词看原文，点名字改派。若一句混有旁白与对白，可以用剪刀拆开。勾选台词后也可以让我调整。';
  return '请核对配音人员和本次制作范围。改派角色后，需要重新确认台词归属。';
});

const handleCapture = (event: PointerEvent): void => {
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
};

const handleResize = (event: PointerEvent): void => {
  if (!desk.value || !(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return;
  const rect = desk.value.getBoundingClientRect();
  width.value = Math.max(320, Math.min(rect.width * 0.45, rect.right - event.clientX));
};

const handleAction = (): void => {
  if (stage.value === 'done') exporting.value = true;
  else handleNext();
};

const handlePause = (): void => {
  clearInterval(timer);
  playing.value = false;
};

const handlePlay = (): void => {
  if (playing.value) return handlePause();
  if (playhead.value === 100) playhead.value = 0;
  playing.value = true;
  timer = setInterval(() => {
    playhead.value++;
    if (playhead.value === 100) handlePause();
  }, 200);
};

const handleDownload = (): void => {
  const names = new Map(speakers.value.map((item) => [item.id, item.name]));
  const content = session.lines.map((line) => names.get(line.speaker) + '：' + line.text).join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  link.download = props.drama.dramaTitle + '-' + props.episode.episodeTitle + '-演绎稿.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  exporting.value = false;
};

watch(stage, () => {
  handlePause();
  playhead.value = 0;
});

onBeforeUnmount(handlePause);
</script>

<style lang="scss" src="./index.scss" scoped></style>
