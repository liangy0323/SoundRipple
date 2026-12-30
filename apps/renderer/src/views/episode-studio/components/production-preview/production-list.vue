<template>
  <div class="production-list__tools">
    <base-segmented v-model="mode" :options="modes" aria-label="清单视图" />
    <span>完整演绎稿 · {{ props.lines.length }} 句</span>
  </div>
  <base-scrollbar :key="mode" class="production-list" aria-label="本集录制清单" tabindex="0">
    <ol v-if="mode === 'script'" class="production-list__rows">
      <li v-for="row in rows" :key="row.number" class="production-list__line">
        <span class="production-list__index">{{ row.number }}</span>
        <div class="production-list__role">
          <strong>{{ row.role.name }}</strong>
          <small>{{ row.role.voiceName }}</small>
        </div>
        <p>
          <span v-if="row.label" class="production-list__kind">{{ row.label }}</span
          >{{ row.text }}
        </p>
        <base-button
          v-if="!props.readonly"
          size="sm"
          variant="icon"
          icon="TextPen"
          :aria-label="'核对第' + row.number + '句'"
          title="返回核对这句"
          @click="emits('locate', row.number)"
        />
      </li>
    </ol>
    <template v-else-if="mode === 'roles'">
      <details v-for="role in props.cast" :key="role.id" class="production-list__group">
        <summary>
          <base-icon icon="ChevronRight" :size="14" />
          <strong>{{ role.name }}</strong>
          <span><base-icon icon="AudioLines" :size="14" /> {{ role.voiceName }}</span>
          <small>{{ role.source === 'clone' ? '克隆音色' : '系统音色' }}</small>
          <span class="production-list__count">{{ byRole.get(role.id)?.length ?? 0 }} 句</span>
        </summary>
        <ol class="production-list__rows">
          <li
            v-for="row in byRole.get(role.id)"
            :key="row.number"
            class="production-list__line production-list__line--role"
          >
            <span class="production-list__index">{{ row.number }}</span>
            <p>
              <span v-if="row.label" class="production-list__kind">{{ row.label }}</span
              >{{ row.text }}
            </p>
            <base-button
              v-if="!props.readonly"
              size="sm"
              variant="icon"
              icon="TextPen"
              :aria-label="'核对第' + row.number + '句'"
              title="返回核对这句"
              @click="emits('locate', row.number)"
            />
          </li>
        </ol>
      </details>
    </template>
    <template v-else>
      <details v-for="(part, index) in props.segments" :key="part.start" class="production-list__group">
        <summary>
          <base-icon icon="ChevronRight" :size="14" />
          <strong>第 {{ index + 1 }} 段</strong>
          <span>第 {{ part.start + 1 }}{{ part.end > part.start + 1 ? '–' + part.end : '' }} 句</span>
          <small v-if="part.longLine" class="production-list__warning">单句较长，建议拆句</small>
          <span class="production-list__count">{{
            part.action === 'reuse' ? '沿用录音' : part.action === 'download' ? '继续下载' : '需要新录'
          }}</span>
        </summary>
        <div class="production-list__mapping">
          <div v-for="(slot, id) in part.slots" :key="id">
            <small>@音频{{ slot }}</small>
            <strong>{{ roles.get(id)?.name }}</strong>
            <span>{{ roles.get(id)?.voiceName }}</span>
          </div>
        </div>
        <base-button
          v-if="!props.readonly"
          size="sm"
          variant="ghost"
          icon="BookOpen"
          @click="emits('locate', part.start + 1)"
          >核对本段原文</base-button
        >
      </details>
    </template>
  </base-scrollbar>
</template>

<script setup lang="ts">
import { lineKinds } from '@/utils';
import type { ProductionLine, ProductionRole, ProductionSegment } from '@soundripple/shared';

/**
 * 三个视图共用主进程核验过的同一份清单，不重新切句或给角色分配编号。
 */
interface Props {
  /**
   * 本集出场角色及音色。
   */
  cast: readonly ProductionRole[];
  /**
   * 按本集顺序排列的台词。
   */
  lines: readonly ProductionLine[];
  /**
   * 录制分段，内置示例没有真实的录制计划。
   */
  segments: readonly ProductionSegment[];
  /**
   * 暂停或失败的任务仍持有本集，不能定位到编辑中的台词。
   */
  readonly?: boolean;
}

const props = defineProps<Props>();

/**
 * 在确认窗口外核对台词。
 */
interface Emits {
  /**
   * 本集原始句序，从一开始。
   */
  locate: [number: number];
}

const emits = defineEmits<Emits>();
const mode = ref(props.readonly && props.segments.length ? 'segments' : 'script');
const modes = computed(() => [
  { value: 'script', label: '原文顺序' },
  { value: 'roles', label: '按角色看' },
  ...(props.segments.length
    ? [{ value: 'segments', label: props.segments.some((part) => part.longLine) ? '录制范围 · 有长句' : '录制范围' }]
    : []),
]);

const roles = computed(() => new Map(props.cast.map((role) => [role.id, role])));
const rows = computed(() =>
  props.lines.map(({ text, speaker, kind }, index) => ({
    number: index + 1,
    role: roles.value.get(speaker)!,
    text,
    label: kind && kind !== 'dialogue' && kind !== 'narration' ? lineKinds[kind] : '',
  }))
);

const byRole = computed(() => {
  const groups = new Map<string, typeof rows.value>();
  for (const row of rows.value) {
    const group = groups.get(row.role.id);
    if (group) group.push(row);
    else groups.set(row.role.id, [row]);
  }
  return groups;
});
</script>

<style lang="scss" src="./production-list.scss" scoped></style>
