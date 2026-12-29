<template>
  <teleport to="body">
    <transition name="base-toast">
      <div
        v-if="message"
        class="base-toast"
        role="status"
        @mouseenter="handlePause"
        @mouseleave="handleResume"
        @focusin="handlePause"
        @focusout="handleResume"
      >
        <base-icon :icon="toneIcons[props.tone]" :class="'base-toast__icon--' + props.tone" :size="18" />
        <span>{{ message }}</span>
        <base-button variant="icon" size="sm" icon="X" aria-label="关闭提示" @click="message = ''" />
      </div>
    </transition>
  </teleport>
</template>

<script setup lang="ts">
import type { FeedbackTone } from '@/types';

const message = defineModel<string>({ required: true });

/**
 * 短消息由父层控制，清空内容或卸载时撤销计时器。
 */
interface Props {
  /**
   * 提示级别决定前置图标和颜色。
   */
  tone?: FeedbackTone;
  /**
   * 自动收起时间，单位为毫秒。传入 0 时仅手动关闭。
   */
  duration?: number;
}

const props = withDefaults(defineProps<Props>(), {
  tone: 'info',
  duration: 3000,
});

const toneIcons = {
  info: 'Info',
  success: 'CircleCheck',
  warning: 'TriangleAlert',
  danger: 'CircleX',
} as const;

let timer: ReturnType<typeof setTimeout> | undefined;

const handlePause = (): void => clearTimeout(timer);

const handleResume = (): void => {
  handlePause();
  if (message.value && props.duration > 0)
    timer = setTimeout(() => {
      message.value = '';
    }, props.duration);
};

watch([message, () => props.duration], handleResume, { immediate: true });

onBeforeUnmount(handlePause);
</script>

<style lang="scss" scoped>
.base-toast {
  position: fixed;
  inset: calc(var(--layout-titlebar-height) + 18px) auto auto 50%;
  translate: -50% 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(460px, 90vw);
  padding: 8px 8px 8px 15px;
  font-size: var(--font-size-md);
  border: 1px solid var(--border-control);
  border-radius: var(--radius-lg);
  background: var(--bg-floating);
  box-shadow: var(--shadow-floating);
  overflow-wrap: anywhere;
  @each $tone in info, success, warning, danger {
    &__icon--#{$tone} {
      color: var(--status-#{$tone});
    }
  }
  &-enter-active,
  &-leave-active {
    transition:
      opacity var(--duration-fast),
      transform var(--duration-enter) var(--ease-out);
  }
  &-enter-from,
  &-leave-to {
    opacity: 0;
    transform: translateY(-6px);
  }
}
</style>
