<template>
  <span
    class="base-crystal-loading"
    :style="{ backgroundColor: props.backgroundColor, '--canvas-size': canvasSize }"
    role="status"
    :aria-label="props.label || '加载中'"
  >
    <span class="base-crystal-loading__visual" aria-hidden="true">
      <canvas v-if="!fallback" ref="canvasRef" @webglcontextlost.prevent="handleLost" />
      <slot v-else name="fallback"><base-spark-loading :size="36" label="" /></slot>
    </span>
    <span v-if="props.label" class="base-crystal-loading__title">{{ props.label }}</span>
  </span>
</template>

<script setup lang="ts">
/**
 * 覆盖最近的定位容器，画布尺寸与覆盖范围相互独立。
 */
interface Props {
  /**
   * 遮罩背景色，支持 CSS 颜色和主题变量。
   */
  backgroundColor?: string;
  /**
   * 关闭动画后保留静态画面。
   */
  animated?: boolean;
  /** 制作进度使用 FoleyStage 的通透粒子效果。 */
  dust?: boolean;
  /**
   * 正方形画布的期望边长，单位为 CSS 像素，空间不足时自动缩小。
   */
  canvasSize?: number;
  /**
   * 球体下方的状态文字，留空时仅显示动画。
   */
  label?: string;
}

const props = withDefaults(defineProps<Props>(), {
  backgroundColor: 'transparent',
  animated: true,
  canvasSize: 240,
  label: '',
});

const canvasRef = useTemplateRef<HTMLCanvasElement>('canvasRef');
const fallback = ref(false);
let ball: ReturnType<typeof import('@/engine/crystalized-ball').mountCrystalizedBall> | undefined;

const canvasSize = computed(() => `${Number.isFinite(props.canvasSize) ? Math.max(1, props.canvasSize) : 240}px`);

const handleLost = (): void => {
  ball?.dispose();
  ball = undefined;
  fallback.value = true;
};

watch(
  () => props.animated,
  (value) => ball?.setAnimated(value)
);

onMounted(async () => {
  try {
    const { mountCrystalizedBall } = props.dust
      ? await import('@/engine/crystal-dust')
      : await import('@/engine/crystalized-ball');
    if (canvasRef.value) ball = mountCrystalizedBall(canvasRef.value, props.animated);
  } catch {
    // 图形设备不可用时保留普通加载指示，不中断调用方的任务。
    handleLost();
  }
});

onBeforeUnmount(() => ball?.dispose());
</script>

<style lang="scss" scoped>
.base-crystal-loading {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 12px;
  border-radius: inherit;
  overflow: hidden;
  color: var(--color-primary);

  &__visual {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    width: min(100%, var(--canvas-size));
    aspect-ratio: 1;
    min-height: 0;
    contain: size;
  }

  canvas {
    display: block;
    color: var(--color-mint);
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
  }

  &__title {
    flex-shrink: 0;
    font-size: var(--font-size-base);
    font-weight: 500;
    color: var(--text-primary);
    letter-spacing: 0.08em;
  }
}
</style>
