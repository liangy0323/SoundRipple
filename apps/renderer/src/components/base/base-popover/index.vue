<template>
  <slot name="trigger" :target="id" />
  <div :id="id" ref="panelRef" class="base-layer base-popover" popover="auto">
    <slot :close="handleClose" />
  </div>
</template>

<script setup lang="ts">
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
}
</style>
