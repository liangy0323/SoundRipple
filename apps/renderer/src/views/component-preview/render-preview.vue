<template>
  <div class="render-preview">
    <base-render-button
      :progress="progress"
      :label="buttonLabel"
      aria-haspopup="dialog"
      :aria-expanded="isOpen"
      @click="handleOpen"
    />
  </div>

  <base-dialog v-model="isOpen" title="音频渲染演示" @close="handleClose">
    <div
      v-loading="showScene && { text: phase, background: 'transparent', animated: running }"
      class="render-preview__stage"
    ></div>
    <div class="render-preview__status">
      <base-icon icon="AudioLines" />
      <span>{{ props.name || '未命名作品' }}</span>
      <output>{{ progress }}%</output>
    </div>
    <progress class="render-preview__progress" aria-label="渲染进度" :value="progress" max="100" />
    <template #footer>
      <base-button v-if="running" @click="handleStop">停止</base-button>
      <base-button v-else @click="handleStart">重新演示</base-button>
      <base-button variant="primary" @click="isOpen = false">{{ running ? '后台运行' : '完成' }}</base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
/**
 * 验收页仅模拟任务进度，实际业务由渲染任务提供状态。
 */
interface Props {
  /**
   * 当前演示作品的名称。
   */
  name: string;
}

const props = defineProps<Props>();

const isOpen = ref(false);
const showScene = ref(false);
const progress = ref<number>();
let timer: ReturnType<typeof setInterval> | undefined;

const running = computed(() => progress.value !== undefined && progress.value < 100);
const buttonLabel = computed(() => {
  if (running.value) return '查看渲染进度';
  return progress.value === 100 ? '查看渲染结果' : '演示音频渲染';
});
const phase = computed(() => {
  const value = progress.value ?? 0;
  if (value < 25) return '正在分析对白节奏';
  if (value < 65) return '正在合成人物声音';
  if (value < 90) return '正在混合环境音';
  return value < 100 ? '正在生成音轨' : '渲染演示完成';
});

const handleStart = (): void => {
  clearInterval(timer);
  progress.value = 0;
  timer = setInterval(() => {
    progress.value = (progress.value ?? 0) + 1;
    if (progress.value === 100) {
      clearInterval(timer);
      timer = undefined;
    }
  }, 150);
};

const handleOpen = (): void => {
  if (timer === undefined && progress.value !== 100) handleStart();
  showScene.value = true;
  isOpen.value = true;
};

const handleStop = (): void => {
  clearInterval(timer);
  timer = undefined;
  isOpen.value = false;
};

const handleClose = async (event: Event): Promise<void> => {
  const dialog = event.currentTarget;
  if (!(dialog instanceof HTMLDialogElement)) return;

  // 等弹窗收回后再释放画布，快速重开时沿用当前实例。
  await Promise.allSettled(dialog.getAnimations().map((animation) => animation.finished));
  if (dialog.open) return;
  showScene.value = false;
  if (timer === undefined && progress.value !== 100) progress.value = undefined;
};

onBeforeUnmount(() => clearInterval(timer));
</script>

<style lang="scss" scoped>
.render-preview {
  position: absolute;
  right: 24px;
  bottom: 24px;
  z-index: 2;

  &__stage {
    height: min(278px, 44vh);
  }

  &__status {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 20px 0 10px;
    font-size: var(--font-size-md);

    span {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    output {
      margin-left: auto;
      color: var(--color-primary);
      font-variant-numeric: tabular-nums;
    }
  }

  &__progress {
    display: block;
    width: 100%;
    height: 5px;
    appearance: none;

    &::-webkit-progress-bar {
      background: var(--bg-hover);
      border-radius: var(--radius-round);
      overflow: hidden;
    }

    &::-webkit-progress-value {
      background: var(--color-primary);
      transition: width var(--duration-fast) linear;
    }
  }
}
</style>
