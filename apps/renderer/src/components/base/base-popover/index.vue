<template>
  <slot name="trigger" :target="id" />
  <div
    :id="id"
    ref="panelRef"
    class="base-layer base-popover"
    :class="{ 'base-popover--menu': props.menu }"
    popover="auto"
  >
    <slot :close="handleClose" />
  </div>
</template>

<script setup lang="ts">
/**
 * 默认展示普通浮层，卡片操作菜单沿触发按钮右侧对齐。
 */
interface Props {
  /**
   * 紧凑菜单优先向下展开，下方空间不足时翻到上方。
   */
  menu?: boolean;
}

const props = defineProps<Props>();
const id = useId();
const panelRef = useTemplateRef<HTMLElement>('panelRef');

/**
 * 触发按钮通过 popovertarget 关联浮层，浏览器处理外部点击与 Esc。
 * 插槽内的提交或取消操作可主动收起浮层。
 */
const handleClose = (): void => panelRef.value?.hidePopover();
</script>

<style lang="scss" scoped>
.base-popover {
  margin-block: 6px;
  padding: 14px;
  max-height: min(380px, 60vh);
  overflow: auto;

  &--menu {
    position-area: bottom span-left;
    position-try-fallbacks:
      flip-block,
      bottom span-right,
      top span-right;
    padding: 5px;
    border-radius: var(--radius-md);
  }
}
</style>
