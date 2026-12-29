<template>
  <span
    class="base-tooltip"
    @pointerenter="handleShow"
    @pointerleave="handleHide"
    @focusin="handleShow"
    @focusout="handleHide"
  >
    <slot :id="id" />
    <span :id="id" ref="tipRef" popover="manual" role="tooltip" class="base-layer base-tooltip__content">{{
      props.text
    }}</span>
  </span>
</template>

<script setup lang="ts">
/**
 * 提示层使用原生顶层定位，避免在带有 overflow 的工具栏内被裁切。
 */
interface Props {
  /**
   * 提示内容，触发控件可通过插槽的 id 设置 aria-describedby。
   */
  text: string;
}

const props = defineProps<Props>();

const id = useId();
const tipRef = useTemplateRef<HTMLElement>('tipRef');

let timer: ReturnType<typeof setTimeout> | undefined;

const handleHide = (): void => {
  clearTimeout(timer);
  tipRef.value?.hidePopover();
  document.removeEventListener('keydown', handleKeydown);
};

const handleKeydown = (event: KeyboardEvent): void => {
  if (event.key === 'Escape') handleHide();
};

const handleShow = (event: Event): void => {
  const source = event.currentTarget;
  if (!(source instanceof HTMLElement)) return;
  clearTimeout(timer);
  document.addEventListener('keydown', handleKeydown);
  timer = setTimeout(() => tipRef.value?.showPopover({ source }), 300);
};

onBeforeUnmount(handleHide);
</script>

<style lang="scss" scoped>
.base-tooltip {
  display: inline-flex;
  &__content {
    position-area: top;
    margin-block: 7px;
    max-width: min(260px, 90vw);
    padding: 6px 10px;
    font-size: var(--font-size-sm);
    color: var(--tooltip-text);
    background: var(--tooltip-bg);
    pointer-events: none;
    border: 0;
    border-radius: var(--radius-sm);
  }
}
</style>
