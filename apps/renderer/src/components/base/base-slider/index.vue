<template>
  <input
    v-model.number="value"
    type="range"
    class="base-slider"
    :min="props.min"
    :max="props.max"
    :step="props.step"
    :style="{ '--progress': progress }"
  />
</template>

<script setup lang="ts">
const value = defineModel<number>({ required: true });

/**
 * 数值滑杆，保留原生方向键、Home 和 End 行为。
 */
interface Props {
  /**
   * 最低可选值。
   */
  min?: number;
  /**
   * 最高可选值。
   */
  max?: number;
  /**
   * 鼠标和键盘的最小步进。
   */
  step?: number;
}

const props = withDefaults(defineProps<Props>(), {
  min: 0,
  max: 100,
  step: 1,
});

const progress = computed(() => {
  const span = props.max - props.min;
  const ratio = span > 0 ? (value.value - props.min) / span : 0;
  return Math.min(100, Math.max(0, ratio * 100)) + '%';
});
</script>

<style lang="scss" scoped>
.base-slider {
  flex: 1;
  min-width: 60px;
  height: 22px;
  margin: 0;
  appearance: none;
  cursor: pointer;
  background: transparent;
  &::-webkit-slider-runnable-track {
    border-radius: var(--radius-round);
    height: 4px;
    background: linear-gradient(to right, var(--color-primary) var(--progress), var(--border-control) var(--progress));
  }
  &::-webkit-slider-thumb {
    appearance: none;
    margin-top: -5px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 3px solid var(--color-primary);
    background: var(--switch-thumb);
    box-shadow: var(--shadow-control);
    transition: transform var(--duration-fast);
  }
  &:enabled:hover::-webkit-slider-thumb {
    transform: scale(1.12);
  }
  &:disabled {
    cursor: not-allowed;
    opacity: var(--disabled-opacity);
  }
}
</style>
