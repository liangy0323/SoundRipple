<template>
  <button
    class="effort-chip"
    type="button"
    :class="{ 'effort-chip--max': displayEffort === 'max' }"
    :disabled="props.disabled"
    :popovertarget="panelId"
    aria-haspopup="dialog"
    :aria-label="'思考强度，' + label"
    :title="'思考强度 · ' + label"
  >
    <base-icon icon="Sparkles" :size="14" />
    <span>{{ displayEffort ? label : '默认思考' }}</span>
  </button>

  <div
    :id="panelId"
    class="base-layer effort-panel"
    popover="auto"
    role="dialog"
    aria-label="思考强度"
    @toggle="handleToggle"
  >
    <div class="effort-panel__heading">
      <span>思考强度</span>
      <strong>{{ label }}</strong>
      <button type="button" class="effort-panel__reset" :disabled="props.disabled || !effort" @click="effort = null">
        恢复默认
      </button>
    </div>

    <base-segmented
      v-if="props.levels.length <= 2"
      class="effort-panel__choices"
      :model-value="effort ?? ''"
      :options="options"
      :disabled="props.disabled"
      aria-label="思考档位"
      @update:model-value="handleChoose"
    />
    <template v-else>
      <div class="effort-panel__ends"><span>更快</span><span>更深入</span></div>
      <div
        class="effort-panel__track"
        :class="{
          'effort-panel__track--max': displayEffort === 'max',
          'effort-panel__track--dragging': dragPosition !== null,
        }"
        :style="{ '--ratio': position / (props.levels.length - 1) }"
      >
        <i v-for="level in props.levels" :key="level" aria-hidden="true" />
        <span v-if="displayEffort && displayEffort !== 'off'" class="effort-panel__fill" aria-hidden="true">
          <span v-for="n in 28" :key="n" class="effort-panel__particle" />
        </span>
        <span
          v-if="effort || props.defaultLevel || dragPosition !== null"
          class="effort-panel__thumb"
          aria-hidden="true"
        />
        <input
          type="range"
          min="0"
          :max="props.levels.length - 1"
          step="any"
          :value="position"
          :disabled="props.disabled"
          aria-label="思考强度"
          :aria-valuetext="accessibleLabel"
          @pointerdown.left="dragPosition = position"
          @input="handleSlide"
          @change="handleRelease"
          @pointercancel="dragPosition = null"
          @click="handleRelease"
          @keydown="handleKeydown"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { THINKING_EFFORT_LABELS } from '@/constants';
import type { ThinkingEffort } from '@/types';

const effort = defineModel<ThinkingEffort | null>({ required: true });

/**
 * 按模型能力在独立选项和多档滑杆之间切换。
 */
interface Props {
  /**
   * 当前模型支持的有序档位。
   */
  levels: readonly ThinkingEffort[];
  /**
   * 模型默认档位，仅用于定位滑杆。
   */
  defaultLevel?: ThinkingEffort;
  /**
   * 发送期间锁定偏好。
   */
  disabled: boolean;
}

const props = defineProps<Props>();

const panelId = useId();
const dragPosition = ref<number | null>(null);

const displayEffort = computed(() =>
  dragPosition.value === null ? effort.value : props.levels[Math.round(dragPosition.value)]
);
const label = computed(() => (displayEffort.value ? THINKING_EFFORT_LABELS[displayEffort.value] : '模型默认'));

const accessibleLabel = computed(() =>
  !displayEffort.value && props.defaultLevel
    ? '模型默认（参考档位：' + THINKING_EFFORT_LABELS[props.defaultLevel] + '）'
    : label.value
);

const options = computed(() => props.levels.map((value) => ({ value, label: THINKING_EFFORT_LABELS[value] })));

const position = computed(() => {
  const level = effort.value ?? props.defaultLevel;
  return dragPosition.value ?? Math.max(0, level ? props.levels.indexOf(level) : 0);
});

const handleChoose = (value: string): void => {
  effort.value = props.levels.find((level) => level === value) ?? null;
};

// 拖动时预览档位，松手后只保存一次，避免每个中间档位都写入设置。
const handleSlide = (event: Event): void => {
  dragPosition.value = (event.target as HTMLInputElement).valueAsNumber;
};

const handleRelease = (event: Event): void => {
  if (dragPosition.value === null) return;

  const input = event.target as HTMLInputElement;
  const index = Math.round(input.valueAsNumber);
  dragPosition.value = null;
  effort.value = props.levels[index];
  input.valueAsNumber = index;
};

const handleToggle = (): void => {
  dragPosition.value = null;
};

const handleKeydown = (event: KeyboardEvent): void => {
  const last = props.levels.length - 1;
  const index = Math.round(position.value);
  const targets: Record<string, number> = {
    ArrowLeft: index - 1,
    ArrowDown: index - 1,
    ArrowRight: index + 1,
    ArrowUp: index + 1,
    Home: 0,
    End: last,
  };
  const next = targets[event.key];
  if (next === undefined) return;

  event.preventDefault();
  dragPosition.value = null;
  effort.value = props.levels[Math.max(0, Math.min(last, next))];
};
</script>

<style lang="scss" src="./effort-picker.scss" scoped></style>
