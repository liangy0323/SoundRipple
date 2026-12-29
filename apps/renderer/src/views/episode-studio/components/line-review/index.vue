<template>
  <section class="line-review">
    <div class="line-review__tools">
      <base-segmented v-model="mode" :options="modes" aria-label="台词视图" />
      <span v-if="mode === 'issues' && issues.length" class="line-review__count">按原文顺序核对</span>
      <span v-else class="line-review__count">共 {{ props.lines.length }} 句</span>
    </div>
    <div v-if="selected.length" class="line-review__batch">
      <span>已选 {{ selected.length }} 句</span>
      <base-select
        :model-value="''"
        :options="options"
        placeholder="批量改派给…"
        aria-label="批量改派"
        @update:model-value="emits('assign', selected, $event)"
      />
      <base-button variant="ghost" size="sm" @click="selected = []">取消选择</base-button>
    </div>
    <base-scrollbar :key="mode" class="line-review__scroll">
      <div class="line-review__body">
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
            v-for="{ line, number } in group.rows"
            :key="line.start"
            class="line-review__row"
            :class="{
              'line-review__row--active': selected.includes(line.start),
              'line-review__row--issue': line.issue,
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
              @update:model-value="emits('assign', [line.start], $event)"
            />
            <button
              class="line-review__text"
              type="button"
              :title="'查看第' + number + '句原文'"
              @click="handleContext(line)"
            >
              {{ line.text }}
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
                variant="icon"
                icon="Scissors"
                size="sm"
                aria-label="拆开台词"
                title="拆开台词"
                :disabled="line.text.length < 2"
                @click="handleSplit(line)"
              />
            </div>
            <div v-if="line.issue" class="line-review__issue">
              <base-icon icon="TriangleAlert" :size="15" />{{ line.issue }}
              <base-button v-if="line.suggestion" size="sm" @click="emits('assign', [line.start], line.suggestion)"
                >采纳 · {{ props.speakers.find((role) => role.id === line.suggestion)?.name }}</base-button
              >
              <base-button v-if="line.speaker" size="sm" @click="emits('assign', [line.start], line.speaker)"
                >保留原判</base-button
              >
            </div>
            <div v-if="context === line.start" class="line-review__context">
              {{ line.start > 90 ? '…' : '' }}{{ props.source.slice(Math.max(0, line.start - 90), line.start)
              }}<mark>{{ line.text }}</mark
              >{{ props.source.slice(line.start + line.text.length, line.start + line.text.length + 90)
              }}{{ props.source.length > line.start + line.text.length + 90 ? '…' : '' }}
            </div>
          </div>
        </component>
      </div>
    </base-scrollbar>
    <base-dialog v-model="splitting" title="拆开台词">
      <div v-if="target" class="line-review__split">
        在原句中点击分界位置，再为两部分指定说话人。
        <textarea readonly :value="target.text" aria-label="选择分界位置" @click="handleOffset" @keyup="handleOffset" />
        <base-select v-model="first" :options="options" placeholder="前半句说话人" aria-label="前半句说话人" />
        <span>{{ target.text.slice(0, offset) }}</span>
        <base-select v-model="second" :options="options" placeholder="后半句说话人" aria-label="后半句说话人" />
        <span>{{ target.text.slice(offset) }}</span>
      </div>
      <template #footer>
        <base-button @click="splitting = false">取消</base-button>
        <base-button variant="primary" :disabled="!pieces.length" @click="handleApply">确认拆开</base-button>
      </template>
    </base-dialog>
  </section>
</template>

<script setup lang="ts">
import type { ScriptLine, StudioSpeaker } from '@/types';
import { splitLine } from '@/utils';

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
}
const props = defineProps<Props>();

/**
 * 所有编辑交给制作台统一撤销与复核。
 */
interface Emits {
  /**
   * 逐句或批量更换说话人。
   */
  assign: [starts: number[], id: string];
  /**
   * 用拆分后的片段替换原句。
   */
  change: [lines: ScriptLine[]];
}
const emits = defineEmits<Emits>();
const context = ref<number | undefined>(props.lines.find((line) => line.issue)?.start);
const target = shallowRef<ScriptLine>();
const splitting = ref(false);
const first = ref('');
const second = ref('');
const offset = ref(0);
const rows = computed(() => props.lines.map((line, index) => ({ line, number: index + 1 })));
const issues = computed(() => rows.value.filter(({ line }) => line.issue));
const mode = ref(issues.value.length ? 'issues' : 'all');
const modes = computed(() => [
  { value: 'issues', label: '重点核对 ' + issues.value.length },
  { value: 'all', label: '全部台词' },
  { value: 'roles', label: '按角色看' },
]);
const options = computed(() => props.speakers.map(({ id, name }) => ({ value: id, label: name })));
const groups = computed(() => {
  if (mode.value !== 'roles')
    return [{ key: mode.value, name: '', rows: mode.value === 'issues' ? issues.value : rows.value }];
  return [...options.value, { value: '', label: '待确认' }]
    .map(({ value, label }) => ({
      key: value,
      name: label,
      rows: rows.value.filter(({ line }) => line.speaker === value),
    }))
    .filter((group) => group.rows.length);
});
const pieces = computed(() => (target.value ? splitLine(target.value, offset.value, first.value, second.value) : []));

const handleContext = (line: ScriptLine): void => {
  context.value = context.value === line.start ? undefined : line.start;
};

const handleLocate = async (start: number): Promise<void> => {
  mode.value = 'all';
  context.value = start;
  await nextTick();
  document.querySelector('.line-review__context')?.scrollIntoView({ block: 'center' });
};

const handleSplit = (line: ScriptLine): void => {
  target.value = line;
  first.value = line.speaker;
  second.value = '';
  offset.value = 0;
  splitting.value = true;
};

const handleOffset = (event: Event): void => {
  offset.value = (event.target as HTMLTextAreaElement).selectionStart;
};

const handleApply = (): void => {
  if (!pieces.value.length) return;
  emits(
    'change',
    props.lines.flatMap((line) => (line === target.value ? pieces.value : [line]))
  );
  splitting.value = false;
  mode.value = 'all';
};

watch(
  () => props.lines,
  () => {
    context.value = mode.value === 'issues' ? issues.value[0]?.line.start : undefined;
  }
);

watch(mode, () => {
  selected.value = [];
});
watch(issues, (next, previous) => {
  if (!next.length && previous.length && mode.value === 'issues') mode.value = 'all';
  if (next.length && !previous.length) {
    mode.value = 'issues';
    context.value = next[0].line.start;
  }
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
