<template>
  <section class="line-review">
    <div class="line-review__tools">
      <base-segmented v-model="mode" :options="modes" aria-label="台词视图" />
      <span v-if="mode === 'issues' && issues.length" class="line-review__count">按原文顺序核对</span>
      <span v-else class="line-review__count">共 {{ props.lines.length }} 句</span>
    </div>
    <div v-if="selected.length" class="line-review__batch">
      <span
        >已选 {{ selected.length }} 句{{
          !props.hideDelete && selected.length === props.lines.length ? ' · 至少保留一句' : ''
        }}</span
      >
      <base-select
        :model-value="''"
        :options="options"
        placeholder="批量改派给…"
        aria-label="批量改派"
        @update:model-value="emits('assign', selected, $event)"
        @change="handleSyncSelect($event)"
      />
      <base-button
        v-if="!props.hideDelete"
        class="line-review__delete"
        variant="ghost"
        size="sm"
        icon="Trash2"
        :disabled="selected.length >= props.lines.length"
        @click="handleRequestDelete(selected)"
        >删除所选</base-button
      >
      <base-button variant="ghost" size="sm" @click="selected = []">取消选择</base-button>
    </div>
    <base-scrollbar :key="mode" class="line-review__scroll">
      <div ref="body" class="line-review__body">
        <div v-if="mode === 'issues' && !issues.length" class="line-review__clear">
          <base-icon icon="CircleCheck" :size="30" />
          <strong>重点问题已处理</strong>
          <base-button variant="ghost" @click="mode = 'all'">查看全部台词</base-button>
        </div>
        <component
          :is="mode === 'roles' ? 'details' : 'div'"
          v-for="group in groups"
          :key="group.key"
          class="line-review__group"
        >
          <summary v-if="mode === 'roles'">
            {{ group.name }} <small>{{ group.rows.length }} 句</small>
          </summary>
          <div
            v-for="{ line, number, issue, risks } in group.rows"
            :key="line.start"
            class="line-review__row"
            :data-start="line.start"
            :class="{
              'line-review__row--active': selection.has(line.start),
              'line-review__row--issue': issue,
              'line-review__row--checked': line.checked,
            }"
          >
            <label class="line-review__number">
              <input v-model="selected" type="checkbox" :value="line.start" :aria-label="'选择第' + number + '句'" />
              {{ String(number).padStart(2, '0') }}
            </label>
            <base-select
              class="line-review__speaker"
              :model-value="line.speaker"
              :options="options"
              placeholder="待确认"
              :aria-label="'第' + number + '句说话人'"
              :title="names.get(line.speaker) || '待确认'"
              @update:model-value="emits('assign', [line.start], $event)"
              @change="handleSyncSelect($event, line.start)"
            />
            <button
              class="line-review__text"
              type="button"
              :title="'查看第' + number + '句原文'"
              :aria-expanded="context === line.start"
              @click="handleContext(line)"
            >
              <small
                v-if="line.kind && line.kind !== 'dialogue' && line.kind !== 'narration'"
                class="line-review__kind"
                >{{ lineKinds[line.kind] }}</small
              >
              <line-comparison v-if="line.originalText" :original="line.originalText" :spoken="line.text" />
              <template v-else>{{ line.text }}</template>
            </button>
            <div class="line-review__actions">
              <base-button
                v-if="mode === 'roles'"
                variant="icon"
                icon="List"
                size="sm"
                title="回到原文顺序"
                aria-label="回到原文顺序"
                @click="handleLocate(line.start)"
              />
              <base-button
                variant="icon"
                icon="BookOpen"
                size="sm"
                aria-label="对照原文"
                title="对照原文"
                @click="handleContext(line)"
              />
              <base-button
                v-if="props.editable"
                variant="icon"
                size="sm"
                icon="TextPen"
                :aria-label="'编辑第' + number + '句台词'"
                title="编辑台词"
                @click="handleEdit(line)"
              />
              <base-button v-if="line.spokenText" variant="ghost" size="sm" @click="emits('restore', line.start)">
                恢复原句
              </base-button>
              <base-button
                v-else
                variant="icon"
                icon="Scissors"
                size="sm"
                aria-label="拆开台词"
                title="拆开台词"
                :disabled="line.text.length < 2"
                @click="handleSplit(line)"
              />
              <base-button
                v-if="!props.hideDelete"
                class="line-review__delete"
                variant="icon"
                icon="Trash2"
                size="sm"
                :aria-label="'删除第' + number + '句台词'"
                :title="props.lines.length === 1 ? '至少保留一句台词' : '删除这句台词'"
                :disabled="props.lines.length === 1"
                @click="handleRequestDelete([line.start])"
              />
            </div>
            <div v-if="risks.length" class="line-review__issue" title="本地提示，仅供结合上下文复核">
              <base-icon icon="TriangleAlert" :size="15" />疑似风险 · {{ risks.join('、') }}
            </div>
            <div v-if="issue" class="line-review__issue">
              <base-icon icon="TriangleAlert" :size="15" />{{ issue }}
              <span v-if="line.candidate">候选 · {{ line.candidate }}</span>
              <base-button
                v-if="line.suggestion && names.has(line.suggestion)"
                size="sm"
                @click="emits('assign', [line.start], line.suggestion)"
                >采纳 · {{ names.get(line.suggestion) }}</base-button
              >
              <base-button
                v-if="line.speaker && names.has(line.speaker)"
                size="sm"
                @click="emits('assign', [line.start], line.speaker)"
                >保留原判</base-button
              >
            </div>
            <div v-if="context === line.start" class="line-review__context">
              {{ line.start > 90 ? '…' : '' }}{{ props.source.slice(Math.max(0, line.start - 90), line.start)
              }}<mark>{{ line.originalText ?? line.text }}</mark
              >{{
                props.source.slice(
                  line.start + (line.originalText ?? line.text).length,
                  line.start + (line.originalText ?? line.text).length + 90
                )
              }}{{ props.source.length > line.start + (line.originalText ?? line.text).length + 90 ? '…' : '' }}
            </div>
          </div>
        </component>
      </div>
    </base-scrollbar>
    <base-dialog v-model="editing" title="编辑台词" class="line-review__dialog">
      <div v-if="editingLine" class="line-review__split">
        <div class="line-review__excerpt">
          <small>原文</small>
          <div>{{ editingLine.originalText ?? editingLine.text }}</div>
        </div>
        <label for="line-draft">修改后</label>
        <textarea id="line-draft" v-model="draft" rows="5" class="line-review__draft" maxlength="2000" />
        <small v-if="!validSpokenText(draft.trim())" role="alert">请填写一句台词，不含换行或音频引用标记。</small>
        <small v-else>仅修改朗读内容。保存后需要重新确认台词。</small>
      </div>
      <template #footer>
        <base-button @click="editing = false">取消</base-button>
        <base-button variant="primary" :disabled="!canEdit" @click="handleSave">保存修改</base-button>
      </template>
    </base-dialog>
    <base-dialog v-model="deleting" title="删除台词">
      这些台词将从校对稿中删除，不再录制。原稿保留，可撤销上一步。
      <div v-for="{ line, number } in pendingDelete" :key="line.start" class="line-review__excerpt">
        <small>第 {{ number }} 句 · {{ names.get(line.speaker) || '待确认' }}</small>
        <div>{{ line.text }}</div>
      </div>
      <template #footer>
        <base-button @click="deleting = false">取消</base-button>
        <base-button variant="danger" @click="handleDelete">删除 {{ pendingDelete.length }} 句</base-button>
      </template>
    </base-dialog>
    <base-dialog v-model="splitting" class="line-review__dialog" title="拆开台词">
      <div v-if="target" class="line-review__split">
        <span
          class="line-review__hint"
          :class="{ 'line-review__hint--invalid': offset !== undefined && !validBoundary }"
          role="status"
        >
          <base-icon icon="Scissors" />
          {{
            offset !== undefined && !validBoundary
              ? '请在完整字符之间拆开，两边都要保留正文。'
              : '点击原句选择分界，或用左右方向键微调。'
          }}
        </span>
        <textarea
          :key="target.start"
          class="base-field"
          readonly
          autofocus
          :value="target.text"
          aria-label="选择分界位置"
          @click="handleOffset"
          @keyup="handleOffset"
          @select="handleOffset"
        />
        <div class="line-review__preview" aria-live="polite">
          <div class="line-review__piece">
            <span>前半句</span>
            <base-select v-model="first" :options="options" placeholder="选择说话人" aria-label="前半句说话人" />
            <p v-if="validBoundary" ref="headPreview">{{ target.text.slice(0, offset) }}</p>
            <small v-else>分界前的台词会显示在这里</small>
          </div>
          <div class="line-review__piece">
            <span>后半句</span>
            <base-select v-model="second" :options="options" placeholder="选择说话人" aria-label="后半句说话人" />
            <p v-if="validBoundary">{{ target.text.slice(offset) }}</p>
            <small v-else>分界后的台词会显示在这里</small>
          </div>
        </div>
      </div>
      <template #footer>
        <base-button @click="splitting = false">取消</base-button>
        <base-button variant="primary" :disabled="!canApply" @click="handleApply">确认拆开</base-button>
      </template>
    </base-dialog>
  </section>
</template>

<script setup lang="ts">
import { canSplitLine, validSpokenText } from '@soundripple/shared';
import LineComparison from './line-comparison.vue';
import { contentRisks, lineKinds } from '@/utils';
import type { ScriptLine, StudioSpeaker } from '@/types';

const selected = defineModel<number[]>({ required: true });

/**
 * 校对视图只改变展示顺序，修改始终指向原句。
 */
interface Props {
  /**
   * 原始顺序的演绎稿。
   */
  lines: readonly ScriptLine[];
  /**
   * 作品选角表。
   */
  speakers: StudioSpeaker[];
  /**
   * 只读对照文本。
   */
  source: string;
  /**
   * 已确认的清单须重新进入校对后才能删除。
   */
  hideDelete?: boolean;
  /** 桌面自建作品可手动修改朗读文本。 */
  editable?: boolean;
}
const props = defineProps<Props>();

/**
 * 所有编辑交给制作台统一撤销与复核。
 */
interface Emits {
  /** 清除当前配音改稿，原文位置不变。 */
  restore: [start: number];
  /** 只替换朗读文本，保留对应的原稿位置。 */
  edit: [start: number, text: string];
  /**
   * 逐句或批量更换说话人。
   */
  assign: [starts: number[], id: string];
  /**
   * 用拆分后的片段替换原句。
   */
  split: [start: number, offset: number, first: string, second: string];
  /**
   * 逐句或批量从校对稿中移除，原稿不变。
   */
  delete: [starts: number[]];
}

const emits = defineEmits<Emits>();
const editing = ref(false);
const editingLine = shallowRef<ScriptLine>();
const draft = ref('');
const canEdit = computed(
  () =>
    editingLine.value &&
    props.lines.includes(editingLine.value) &&
    draft.value.trim() !== editingLine.value.text &&
    validSpokenText(draft.value.trim())
);
const handleEdit = (line: ScriptLine): void => {
  editingLine.value = line;
  draft.value = line.text;
  editing.value = true;
};
const handleSave = (): void => {
  if (!canEdit.value || !editingLine.value) return;
  emits('edit', editingLine.value.start, draft.value.trim());
  editing.value = false;
};
const body = useTemplateRef<HTMLDivElement>('body');
const headPreview = useTemplateRef<HTMLParagraphElement>('headPreview');
const target = shallowRef<ScriptLine>();
const splitting = ref(false);
const deleting = ref(false);
const pendingDelete = shallowRef<typeof rows.value>([]);
const first = ref('');
const second = ref('');
const offset = ref<number>();
const selection = computed(() => new Set(selected.value));
const names = computed(() => new Map(props.speakers.map((role) => [role.id, role.name])));
const rows = computed(() =>
  props.lines.map((line, index) => ({
    line,
    number: index + 1,
    risks: contentRisks(line.text),
    issue: line.issue || (!line.speaker ? '请确认说话人' : ''),
  }))
);
const risky = computed(() => rows.value.filter((row) => row.risks.length));
const modified = computed(() => rows.value.filter(({ line }) => line.originalText));
const issues = computed(() => rows.value.filter(({ issue }) => issue));
const context = ref<number | undefined>(issues.value[0]?.line.start);
const mode = ref(issues.value.length ? 'issues' : 'all');
const modes = computed(() => [
  { value: 'issues', label: '重点核对 ' + issues.value.length },
  { value: 'all', label: '全部台词' },
  { value: 'roles', label: '按角色看' },
  ...(risky.value.length ? [{ value: 'risk', label: '疑似风险 ' + risky.value.length }] : []),
  ...(modified.value.length ? [{ value: 'modified', label: '已修改 ' + modified.value.length }] : []),
]);
const options = computed(() => props.speakers.map(({ id, name }) => ({ value: id, label: name })));
watch(modes, (items) => {
  if (!items.some((item) => item.value === mode.value)) mode.value = 'all';
});
const groups = computed(() => {
  if (mode.value === 'modified') return [{ key: 'modified', name: '', rows: modified.value }];
  if (mode.value === 'risk') return [{ key: 'risk', name: '', rows: risky.value }];
  if (mode.value !== 'roles')
    return [{ key: mode.value, name: '', rows: mode.value === 'issues' ? issues.value : rows.value }];
  const byRole = new Map<string, typeof rows.value>();
  for (const row of rows.value) {
    const id = row.line.speaker;
    const group = byRole.get(id);
    if (group) group.push(row);
    else byRole.set(id, [row]);
  }
  return [...byRole].map(([key, lines]) => ({ key, name: names.value.get(key) ?? '待确认', rows: lines }));
});
const validBoundary = computed(
  () => target.value && offset.value !== undefined && canSplitLine(target.value.text, offset.value)
);
const canApply = computed(() => validBoundary.value && names.value.has(first.value) && names.value.has(second.value));

// 原生 select 会在提交前先改变显示值。只回显已保存的归属，失败时同一个选项仍可重试。
const handleSyncSelect = async (event: Event, start?: number): Promise<void> => {
  const select = event.target as HTMLSelectElement;
  await nextTick();
  if (!select.isConnected) return;
  select.value = start === undefined ? '' : (props.lines.find((line) => line.start === start)?.speaker ?? '');
};

const handleContext = (line: ScriptLine): void => {
  context.value = context.value === line.start ? undefined : line.start;
};

const handleLocate = async (start: number): Promise<void> => {
  mode.value = 'all';
  // 已采用的台词自带原句，定位后无需再展开一份原稿上下文。
  context.value = modified.value.some(({ line }) => line.start === start) ? undefined : start;
  await nextTick();
  if (mode.value !== 'all') return;
  const text = body.value?.querySelector<HTMLButtonElement>('[data-start="' + start + '"] .line-review__text');
  text?.focus({ preventScroll: true });
  text?.scrollIntoView({ block: 'center' });
};

const handleSplit = (line: ScriptLine): void => {
  target.value = line;
  first.value = line.speaker;
  second.value = '';
  offset.value = undefined;
  splitting.value = true;
};

const handleRequestDelete = (starts: number[]): void => {
  if (!starts.length || starts.length >= props.lines.length) return;
  const targets = new Set(starts);
  pendingDelete.value = rows.value.filter(({ line }) => targets.has(line.start));
  deleting.value = pendingDelete.value.length === starts.length;
};

const handleDelete = (): void => {
  if (!deleting.value) return;
  deleting.value = false;
  emits(
    'delete',
    pendingDelete.value.map(({ line }) => line.start)
  );
};

const handleOffset = (event: Event): void => {
  const input = event.target as HTMLTextAreaElement;
  if (!target.value) return;
  // textarea 把 Windows 的 CRLF 归一为 LF，持久化分界仍须以原稿 UTF-16 位置为准。
  const text = target.value.text;
  let point = input.selectionDirection === 'forward' ? input.selectionEnd : input.selectionStart;
  for (let i = text.indexOf('\r\n'); i >= 0 && i < point; i = text.indexOf('\r\n', i + 2)) point++;
  offset.value = point;
};

const handleApply = (): void => {
  const line = target.value;
  if (!splitting.value || !canApply.value || !line || offset.value === undefined || !props.lines.includes(line)) return;
  emits('split', line.start, offset.value, first.value, second.value);
  splitting.value = false;
  void handleLocate(line.start);
};

// 长台词默认展示分界两侧相邻的文字，调整光标时无需滚动查找句末。
watch(
  offset,
  () => {
    const preview = headPreview.value;
    if (preview) preview.scrollTop = preview.scrollHeight;
  },
  { flush: 'post' }
);

watch(
  () => props.lines,
  (lines) => {
    deleting.value = false;
    if (target.value && !lines.includes(target.value)) splitting.value = false;
    if (mode.value === 'issues') context.value = issues.value[0]?.line.start;
    else if (!lines.some((line) => line.start === context.value)) context.value = undefined;
  }
);

watch(mode, (next) => {
  selected.value = [];
  if (next === 'issues') context.value = issues.value[0]?.line.start;
});

watch(issues, (next, previous) => {
  if (!next.length && previous.length && mode.value === 'issues') mode.value = 'all';
  if (next.length && !previous.length) {
    mode.value = 'issues';
    context.value = next[0].line.start;
  }
});

defineExpose({ locate: handleLocate });
</script>

<style lang="scss" src="./index.scss" scoped></style>
