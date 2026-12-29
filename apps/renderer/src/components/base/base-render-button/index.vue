<template>
  <button
    type="button"
    class="base-render-button"
    :aria-label="hint"
    @pointerenter="hovered = true"
    @pointerleave="hovered = false"
  >
    <base-crystal-loading :canvas-size="64" :animated="running || hovered" aria-hidden="true">
      <template #fallback><base-icon icon="AudioLines" :size="24" /></template>
    </base-crystal-loading>

    <span class="base-render-button__hint" aria-hidden="true">
      <base-icon v-if="percent === 100" icon="Check" :size="14" />
      {{ hint }}
    </span>
  </button>
</template>

<script setup lang="ts">
/**
 * 仅展示渲染状态，任务调度、点击行为和停靠位置由工作区负责。
 */
interface Props {
  /**
   * 百分比。未传入时待机，达到 100 时在提示中显示完成标记。
   */
  progress?: number;
  /**
   * 按钮的操作名称，同时用于悬浮提示。
   */
  label?: string;
}

const props = withDefaults(defineProps<Props>(), {
  label: '渲染音频',
});

const hovered = ref(false);

const percent = computed(() => {
  const value = props.progress;
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(100, Math.floor(value)));
});
const running = computed(() => percent.value !== undefined && percent.value < 100);
const hint = computed(() => (running.value ? `${props.label} · ${percent.value}%` : props.label));
</script>

<style lang="scss" src="./index.scss" scoped></style>
