<template>
  <base-dialog v-model="open" title="确认音频制作">
    <div class="production-preview">
      <strong>完整演绎稿 · {{ props.session.lines.length }} 句</strong>
      <span>共 {{ cast.length }} 位配音，展开可核对每位的台词。</span>
      <details v-for="row in cast" :key="row.role.id">
        <summary>
          {{ row.role.name }} · {{ availableVoices.get(row.role.voiceId)?.name ?? '音色不可用' }}
          <span>{{ row.rows.length }} 句</span>
        </summary>
        <p v-for="line in row.rows" :key="line.start">{{ line.text }}</p>
      </details>
      <div class="production-preview__hint">本地演示仅模拟整集制作进度，不调用火山方舟，不生成音频，不产生费用。</div>
    </div>
    <template #footer>
      <base-button @click="open = false">返回核对</base-button>
      <base-button variant="primary" :disabled="!valid" @click="handleStart">模拟整集制作</base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { useStudioStore } from '@/stores';
import type { EpisodeSession, StudioSpeaker } from '@/types';
import { voiceSnapshot } from '@/utils';

const open = defineModel<boolean>({ required: true });

/**
 * 发送前供创作者确认本次范围与实际声源。
 */
interface Props {
  /**
   * 当前集的演绎稿和校对结果。
   */
  session: EpisodeSession;
  /**
   * 本剧实际选角。
   */
  speakers: StudioSpeaker[];
}
const props = defineProps<Props>();

/**
 * 仅触发本地进度演示。
 */
interface Emits {
  /**
   * 每次操作必须由用户主动提交。
   */
  start: [];
}
const emits = defineEmits<Emits>();
const { availableVoices } = storeToRefs(useStudioStore());
const cast = computed(() =>
  props.speakers
    .map((role) => ({ role, rows: props.session.lines.filter((line) => line.speaker === role.id) }))
    .filter((item) => item.rows.length)
);
const valid = computed(
  () =>
    props.session.stage === 'produce' &&
    props.session.lines.length > 0 &&
    props.session.voiceSnapshot === voiceSnapshot(props.session.lines, props.speakers) &&
    props.session.lines.every(
      (line) =>
        !line.issue &&
        props.speakers.some((role) => role.id === line.speaker && availableVoices.value.has(role.voiceId))
    )
);

const handleStart = (): void => {
  if (!valid.value) return;
  open.value = false;
  emits('start');
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
