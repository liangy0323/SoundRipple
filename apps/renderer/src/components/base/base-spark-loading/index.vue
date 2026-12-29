<template>
  <span
    class="base-spark-loading"
    :style="loadingStyle"
    :role="props.label ? 'status' : undefined"
    :aria-label="props.label || undefined"
    :aria-hidden="props.label ? undefined : true"
  >
    <svg class="base-spark-loading__svg" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient :id="gradientId" gradientUnits="userSpaceOnUse" x1="0" y1="-14" x2="0" y2="14">
          <stop class="base-spark-loading__highlight" offset="0%" stop-color="currentColor" />
          <stop offset="100%" stop-color="currentColor" />
        </linearGradient>
        <path
          :id="starId"
          d="M 0,-14 C 0.7,-14 1,-13.4 1.2,-12.6 C 2.9,-5.6 5.6,-2.9 12.6,-1.2 C 13.4,-1 14,-0.7 14,0 C 14,0.7 13.4,1 12.6,1.2 C 5.6,2.9 2.9,5.6 1.2,12.6 C 1,13.4 0.7,14 0,14 C -0.7,14 -1,13.4 -1.2,12.6 C -2.9,5.6 -5.6,2.9 -12.6,1.2 C -13.4,1 -14,0.7 -14,0 C -14,-0.7 -13.4,-1 -12.6,-1.2 C -5.6,-2.9 -2.9,-5.6 -1.2,-12.6 C -1,-13.4 -0.7,-14 0,-14 Z"
        />
      </defs>
      <use class="base-spark-loading__star base-spark-loading__star--first" :href="starReference" :fill="starFill" />
      <use class="base-spark-loading__star base-spark-loading__star--second" :href="starReference" :fill="starFill" />
    </svg>
  </span>
</template>

<script setup lang="ts">
/**
 * 双星交替环绕，用于音色处理等需要等待的任务。
 */
interface Props {
  /**
   * 图标边长，单位为像素。
   */
  size?: number;
  /**
   * 星形的基色，默认跟随主题主色。
   */
  color?: string;
  /**
   * 单次环绕时长，单位为毫秒，最短 120 毫秒。
   */
  duration?: number;
  /**
   * 读屏状态文案。已有可见文案时传空字符串，避免重复播报。
   */
  label?: string;
}

const props = withDefaults(defineProps<Props>(), {
  size: 24,
  color: 'var(--color-primary)',
  duration: 2000,
  label: '加载中',
});

const instanceId = useId();
const starId = `base-spark-loading-star-${instanceId}`;
const gradientId = `base-spark-loading-fill-${instanceId}`;
const starReference = `#${starId}`;
const starFill = `url(#${gradientId})`;

const loadingStyle = computed(() => {
  const size = Number.isFinite(props.size) ? Math.max(1, props.size) : 24;
  const duration = Number.isFinite(props.duration) ? Math.max(120, props.duration) : 2000;

  return {
    width: `${size}px`,
    height: `${size}px`,
    color: props.color,
    '--base-spark-loading-duration': `${duration}ms`,
  };
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
