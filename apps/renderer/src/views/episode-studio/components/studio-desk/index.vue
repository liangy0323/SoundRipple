<template>
  <studio-progress
    v-if="task"
    :task="task"
    :count="count"
    :source="props.episode.script"
    :title="props.drama.dramaTitle + ' · ' + props.episode.episodeTitle"
    :can-recover="stage === 'produce'"
    :review-model="rejected && model ? model.label || model.model : undefined"
    :needs-model="!!rejected && !model"
    :reviewing="reviewing"
    @review="reviewRejected"
    @background="emits('background')"
    @confirm="confirming = true"
    @cancel="handleCancel"
  />
  <section v-else-if="session.result" class="studio-editor studio-editor--reading" role="status">
    <template v-if="session.result === 'failed'">
      <strong>剧本已生成，暂时无法从本地工作区读取。</strong>
      <small>重新读取不会调用模型。</small>
      <base-button variant="primary" icon="RefreshCw" @click="studio.startTask(props.drama, props.episode)">
        重新读取剧本
      </base-button>
    </template>
    <span v-else>正在读取剧本…</span>
  </section>
  <div v-else ref="desk" class="studio-desk">
    <section class="studio-editor" aria-label="单集制作">
      <header class="studio-editor__head">
        <h1>{{ reading ? '分角色剧本' : labels[stage] }}</h1>
        <small v-if="stage === 'source'">{{ count }} 字</small>
        <small v-else-if="stage === 'review' && local && !session.reviewError" role="status">
          {{ studio.saving ? '正在保存…' : session.reviewRev ? '已保存到本地' : '' }}
        </small>
        <div class="studio-editor__tools">
          <source-extract
            v-if="local && stage === 'source'"
            :key="props.episode.id"
            :drama-id="props.drama.id"
            :episode-id="props.episode.id"
            :source="props.episode.script ?? ''"
            :disabled="blocked || busy !== undefined"
            @apply="handleScript"
          />
          <template v-if="stage !== 'source'">
            <base-button
              v-if="stage !== 'cast' && stage !== 'done'"
              variant="icon"
              size="sm"
              icon="Undo2"
              :disabled="!session.previous || !!session.reviewError || busy !== undefined"
              aria-label="撤销校对"
              title="撤销校对"
              @click="handleUndo"
            />
            <base-button
              v-if="stage === 'cast' && !reading"
              variant="ghost"
              size="sm"
              icon="FileText"
              @click="reading = true"
            >
              查看剧本
            </base-button>
            <base-button
              v-if="stage === 'cast' || (stage === 'done' && session.master)"
              variant="ghost"
              size="sm"
              icon="ArrowDownToLine"
              @click="handleDownload"
            >
              导出 TXT
            </base-button>
            <base-button variant="ghost" size="sm" icon="BookOpen" @click="original = true">原稿对照</base-button>
            <base-button
              v-if="stage !== 'cast' && stage !== 'done'"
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
      <script-reader
        v-else-if="reading || stage === 'done'"
        :rows="rows"
        :active-line="stage === 'done' ? activeLine : -1"
        :playing="!!playing"
      />
      <speaker-cast
        v-else-if="stage === 'cast'"
        :drama="props.drama"
        :episode-id="props.episode.id"
        :speakers="speakers"
        :lines="session.lines"
        :checking="checking"
      />
      <line-review
        v-else
        ref="review"
        v-model="selected"
        :hide-delete="stage !== 'review'"
        :inert="busy !== undefined || session.reviewError"
        :source="props.episode.script ?? ''"
        :lines="session.lines"
        :speakers="speakers"
        @assign="handleAssign"
        @edit="
          (start, text) =>
            studio.saveReview(props.drama.id, props.episode.id, { action: 'polish', changes: [{ start, text }] })
        "
        :editable="local"
        @restore="studio.saveReview(props.drama.id, props.episode.id, { action: 'restore', start: $event })"
        @split="handleSplit"
        @delete="handleDelete"
      />
      <div v-if="stage === 'done' && session.master" class="studio-editor__player">
        <episode-player
          :key="session.master.id"
          v-model:playing="playing"
          :episode-id="props.episode.id"
          :master="session.master"
          @line="activeLine = $event"
          :title="props.episode.episodeTitle"
          @unavailable="studio.checkMaster(props.drama.id, props.episode.id, $event)"
        />
      </div>
      <footer v-if="local && stage === 'source'" class="studio-editor__footer">
        <analysis-submit
          :disabled="blocked || busy !== undefined || session.extraction === 'pending'"
          @confirm="handleAnalyze"
        />
      </footer>
      <footer v-else-if="session.reviewError" class="studio-editor__footer">
        <span role="alert" class="studio-editor__status studio-editor__status--warning"
          >未能确认校对结果，请重新读取本地记录。</span
        >
        <base-button :disabled="studio.saving" icon="RefreshCw" @click="handleReload">重新读取</base-button>
      </footer>
      <footer v-else-if="reading" class="studio-editor__footer">
        <span class="studio-editor__status">
          <base-icon icon="FileText" />
          {{ readingStatus }}
        </span>
        <base-button variant="primary" icon="UsersRound" @click="reading = false">角色配音</base-button>
      </footer>
      <footer v-else class="studio-editor__footer">
        <span class="studio-editor__status" :class="{ 'studio-editor__status--warning': blocked || exportFailed }">
          <base-icon :icon="blocked || exportFailed ? 'CircleAlert' : stage === 'source' ? 'Info' : 'CircleCheck'" />
          {{ status }}
        </span>
        <base-button
          v-if="canSkipAuthorNote"
          size="sm"
          :disabled="busy !== undefined"
          title="保留原稿，略过篇末附言的配音。可撤销。"
          @click="handleSkipAuthorNote"
          >略过作者附言</base-button
        >
        <base-button v-if="stage === 'produce' || stage === 'done'" variant="ghost" size="sm" @click="handleReopen"
          >重新校对</base-button
        >
        <template v-if="stage === 'done' && session.master">
          <base-button
            v-if="delivery && !exportFailed"
            size="sm"
            variant="ghost"
            :disabled="delivery.status === 'stopping'"
            @click="jobs.remove(delivery)"
            >取消导出</base-button
          >
          <base-button
            variant="primary"
            icon="FolderOutput"
            :title="withLrc ? '保存 WAV 和同名 LRC 字幕' : '将整集另存为 WAV 音频'"
            :disabled="blocked"
            :loading="jobs.choosingExport || (!!delivery && !exportFailed)"
            @click="jobs.exportMaster(session.master.id)"
            >{{ exportLabel }}</base-button
          >
        </template>
        <base-button
          v-else-if="(stage === 'cast' || stage === 'review') && checkFailed"
          icon="RefreshCw"
          @click="handleCheckCast"
          >重新检查</base-button
        >
        <base-button
          v-else-if="(stage === 'review' || stage === 'produce') && missing.length"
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
        <base-render-button
          v-if="stage === 'produce'"
          :disabled="blocked"
          :label="actions[stage]"
          @click="handleAction"
        />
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
      :local="local"
      :intro="reading ? '核对本集剧本' : stage === 'done' && !session.master ? '制作演示已完成' : intros[stage]"
      :guide="proposals.length ? '' : guide"
      :pending="pending"
      :messages="session.messages"
      :selected="selected.length"
      :content="editable"
      :busy="busy !== undefined || !!session.reviewError || reviewing"
      @close="collapsed = true"
      @clear="selected = []"
      @command="command"
    >
      <template #suggestions>
        <div v-if="reviewing" role="status">
          正在用 {{ model?.label || model?.model }} 逐句检查 {{ selected.length }} 句…
        </div>
        <div v-else-if="proposals.length" class="studio-desk__suggestions">
          <article v-for="item in proposals" :key="item.start">
            <base-button size="sm" variant="ghost" @click="review?.locate(item.start)"
              >第 {{ item.number }} 句 · 定位</base-button
            >
            <div>{{ item.reason }}</div>
            <p>原句 · {{ item.before }}</p>
            <label><input v-model="accepted" type="checkbox" :value="item.start" /> 建议 · {{ item.text }}</label>
          </article>
          <base-button variant="primary" size="sm" :disabled="!accepted.length || busy !== undefined" @click="apply">{{
            accepted.length ? '采用勾选的 ' + accepted.length + ' 句' : '采用勾选'
          }}</base-button>
          <base-button variant="ghost" size="sm" @click="discard">保留原文</base-button>
        </div>
      </template>
      <template #review="{ instruction }">
        <base-button
          v-if="editable && (selected.length || riskStarts.length)"
          size="sm"
          icon="Sparkles"
          :disabled="reviewing || busy !== undefined"
          @click="reviewSelection"
        >
          {{ selected.length ? 'AI 合规润色' : 'AI 复核风险 · ' + riskStarts.length + ' 句' }}
        </base-button>
        <review-suggestion
          v-if="local && stage === 'review' && selected.length && !session.reviewError && !reviewing"
          :drama-id="props.drama.id"
          :episode-id="props.episode.id"
          :instruction="instruction"
          :starts="selected"
          :speakers="speakers"
          @apply="handleAssign"
        />
      </template>
    </studio-agent>
    <base-dialog v-model="original" title="原稿对照" class="studio-desk__original">
      <div class="studio-desk__text">
        <template v-if="authorNote">
          <span>{{ authorNote.before }}</span>
          <span class="studio-desk__author-note">{{ authorNote.text }}</span>
          <span v-if="authorNote.after">{{ authorNote.after }}</span>
        </template>
        <template v-else>{{ props.episode.script }}</template>
      </div>
      <template v-if="local && stage !== 'source'" #footer>
        <analysis-submit again :disabled="busy !== undefined" @confirm="handleAnalyze" @configure="original = false" />
      </template>
    </base-dialog>
  </div>
  <production-preview
    v-if="stage === 'produce'"
    v-model="confirming"
    :drama="props.drama"
    :episode="props.episode"
    :session="session"
    :speakers="speakers"
    :recovering="!!task?.recording"
    @download="handleDownload"
    @locate="handleLocate"
    @start="handleStart"
  />
</template>

<script setup lang="ts">
import EpisodePlayer from '@/components/business/episode-player/index.vue';
import StudioProgress from '../studio-progress/index.vue';
import SourceExtract from './source-extract.vue';
import AnalysisSubmit from './analysis-submit.vue';
import ScriptReader from './script-reader.vue';
import NovelCover from '@/components/business/novel-cover/index.vue';
import ReviewSuggestion from '../studio-agent/review-suggestion.vue';
import StudioAgent from '../studio-agent/index.vue';
import LineReview from '../line-review/index.vue';
import SpeakerCast from '../speaker-cast/index.vue';
import ProductionPreview from '../production-preview/index.vue';
import { useContentReview } from '../../composables/use-content-review';
import { useEpisodeStudio } from '../../composables/use-episode-studio';
import { useSettingsStore, useStudioStore, useStudioTasksStore } from '@/stores';
import { contentRisks, formatScript, getScriptRows } from '@/utils';
import type { TaskStart } from '@soundripple/shared';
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
const actionsState = useEpisodeStudio(props);
const {
  session,
  selected,
  busy,
  task,
  confirming,
  speakers,
  issues,
  missing,
  canSkipAuthorNote,
  handleScript,
  handleNext,
  handleAssign,
  handleSplit,
  handleDelete,
  handleSkipAuthorNote,
  handleReopen,
  handleUndo,
  handleStart,
  handleCancel,
} = actionsState;
const studio = useStudioStore();
const jobs = useStudioTasksStore();
const settings = useSettingsStore();
const withLrc = computed(() => settings.exportConfig.exportLrcSubtitle);
const activeLine = ref(-1);
const playing = ref('');
watch(
  () => session.master?.id,
  () => {
    activeLine.value = -1;
  }
);
const local = studio.isDesktop;
const labels = {
  source: '原稿确认',
  cast: '角色配音',
  review: '台词校对',
  produce: '音频制作',
  done: '整集回听',
};
const actions = {
  source: '确认并分析原稿',
  cast: '进入台词校对',
  review: '确认台词归属',
  produce: '制作整集',
  done: '导出 TXT',
};
const intros = {
  source: '从这份原稿开始',
  cast: '核对本集的声音',
  review: '谁在说这句话？',
  produce: '准备制作整集',
  done: '整集制作完成',
};
const desk = useTemplateRef<HTMLDivElement>('desk');
const review = useTemplateRef<InstanceType<typeof LineReview>>('review');
const width = ref(390);
const collapsed = ref(false);
const {
  editable,
  model,
  rejected,
  riskStarts,
  pending,
  proposals,
  accepted,
  discard,
  reviewRejected,
  reviewSelection,
  command,
  apply,
} = useContentReview(
  props.drama.id,
  props.episode.id,
  actionsState,
  collapsed,
  (start) => void review.value?.locate(start)
);
const reviewing = computed(() => !!pending.value);
const original = ref(false);
const reading = ref(false);
const checking = ref(false);
const checkFailed = ref(false);
const stage = computed(() => session.stage);
const delivery = computed(() =>
  stage.value === 'done' && session.master ? jobs.exportFor(session.master.id) : undefined
);
const exportFailed = computed(() => delivery.value?.status === 'failed');
const exportLabel = computed(() => {
  const task = delivery.value;
  if (!task) return '导出成品';
  if (task.status === 'queued') return '等待导出';
  if (task.status === 'stopping') return '正在取消';
  if (task.status === 'running') return '导出中 ' + task.progress + '%';
  return task.reason === 'EXPORT_SOURCE' ? '重新导出' : '重新选位置';
});
const rows = computed(() => getScriptRows(session.lines, speakers.value));
const authorNote = computed(() => {
  const range = session.lines.at(-1)?.excluded?.find((item) => item.reason === 'author-note');
  if (!range) return;
  const script = props.episode.script ?? '';
  return {
    before: script.slice(0, range.start),
    text: script.slice(range.start, range.end),
    after: script.slice(range.end),
  };
});
const readingStatus = computed(() => {
  const detail = ['共 ' + rows.value.length + ' 句'];
  if (riskStarts.value.length) detail.push(riskStarts.value.length + ' 句疑似内容风险');
  if (issues.value) detail.push(issues.value + ' 句待确认');
  if (authorNote.value) detail.push('已略过篇末作者附言');
  return detail.join(' · ');
});
const count = computed(() => (props.episode.script ?? '').replace(/\s/g, '').length);
const blocked = computed(() => {
  if (stage.value === 'source') return !count.value;
  if (studio.saving || busy.value !== undefined || checking.value) return true;
  if (stage.value === 'done') return false;
  if (stage.value === 'cast') return checkFailed.value || !!missing.value.length;
  return !session.lines.length || !!issues.value || !!missing.value.length;
});
const status = computed(() => {
  if (stage.value === 'source') return '确认后将保留原稿，单独生成演绎稿';
  if (checkFailed.value && (stage.value === 'review' || stage.value === 'cast')) return '暂时无法检查音色，请重试';
  if (stage.value === 'cast' && checking.value) return '正在检查音色…';
  if (exportFailed.value) return jobs.exportFailure(delivery.value?.reason);
  if (stage.value === 'done')
    return session.master
      ? (withLrc.value ? 'WAV + LRC' : 'WAV') +
          ' · 整集 ' +
          session.lines.length +
          ' 句' +
          (session.master.estimated ? ' · 时间估算' : '')
      : '整集制作演示完成 · 无音频文件';
  if (missing.value.length)
    return missing.value.length > 2
      ? '还有 ' + missing.value.length + ' 位出场者待配音'
      : '请为' + missing.value.join('、') + '确认角色和音色';
  if (stage.value === 'cast') return '已分为 ' + session.lines.length + ' 句，下一步核对说话人';
  if (issues.value) return '还有 ' + issues.value + ' 句需要核对';
  if (stage.value === 'review') return '请核对全部台词及旁白归属';
  return '已确认台词归属 · 全集 ' + session.lines.length + ' 句';
});
const guide = computed(() => {
  if (stage.value === 'source' && props.episode.script) {
    const terms = contentRisks(props.episode.script);
    if (terms.length)
      return (
        '本地提示 · ' + terms.slice(0, 6).join('、') + ' 等表达值得结合上下文复核。分析后可在台词校对查看疑似风险。'
      );
  }
  if (stage.value === 'cast' && riskStarts.value.length)
    return '本地提示 ' + riskStarts.value.length + ' 句疑似内容风险，进入台词校对后可逐句检查。';
  if (stage.value === 'source') return '先在左侧核对文字。我会按原文整理旁白和对白，把无法判断的说话人留给你确认。';
  if (stage.value === 'done')
    return session.master
      ? withLrc.value
        ? '回听时自动跟随当前台词。导出成品时同时保存 WAV 和同名 LRC 字幕。'
        : '回听时自动跟随当前台词。可在导出设置中开启同名 LRC 字幕。'
      : '开发样例只演示进度，可以导出分角色剧本。';
  if (reading.value) return '逐句对照原文，检查是谁在说话。选好音色后，可在「台词校对」里处理疑问。';
  if (stage.value === 'cast')
    return '本集共 ' + session.lines.length + ' 句。请为旁白和出场人物选好音色，缺少的角色可以在这里添加。';
  if (selected.value.length)
    return (
      '选中了 ' +
      selected.value.length +
      ' 句。输入「改为旁白」或「改为角色名」即可批量改派。' +
      (local && stage.value === 'review' ? '拿不准时可点「AI 判断」。' : '')
    );
  if (stage.value === 'review')
    return '点台词看原文，点名字改派。用剪刀拆句，用垃圾桶删除不需要配音的内容。也可勾选多句一起处理。';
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

const handleCheckCast = async (): Promise<boolean> => {
  if (checking.value) return false;
  checking.value = true;
  checkFailed.value = !(await studio.checkBindings(props.drama.id));
  checking.value = false;
  return !checkFailed.value;
};

const handleReload = async (): Promise<void> => {
  selected.value = [];
  await studio.reloadReview(props.drama.id, props.episode.id);
};

const handleLocate = async (number: number): Promise<void> => {
  confirming.value = false;
  await nextTick();
  const line = session.lines[number - 1];
  if (line) await review.value?.locate(line.start);
};

const handleAction = async (): Promise<void> => {
  if (stage.value === 'done') return handleDownload();
  const before = stage.value;
  if (blocked.value) return;
  if (
    (before === 'cast' || before === 'review') &&
    (!(await handleCheckCast()) || reading.value || stage.value !== before || missing.value.length)
  )
    return;
  await handleNext();
};

const handleAnalyze = (director: NonNullable<TaskStart['director']>): void => {
  original.value = false;
  void studio.startTask(props.drama, props.episode, director);
};

const handleDownload = (): void => {
  const content = formatScript(rows.value);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  link.download = props.drama.dramaTitle + '-' + props.episode.episodeTitle + '-演绎稿.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

watch(
  () => !!session.lines[0]?.kind,
  (ready) => {
    reading.value = stage.value === 'cast' && ready;
  },
  { immediate: true }
);

watch(
  [() => stage.value === 'cast' && !reading.value, () => studio.availableVoices],
  ([visible]) => {
    if (visible) void handleCheckCast();
  },
  { immediate: true }
);

watch(stage, () => {
  if (stage.value !== 'cast') reading.value = false;
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
