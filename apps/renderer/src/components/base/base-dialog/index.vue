<template>
  <dialog
    ref="dialogRef"
    class="base-dialog"
    :aria-labelledby="titleId"
    :closedby="props.busy ? 'none' : 'any'"
    @close="handleClose"
  >
    <header class="base-dialog__head">
      <h2 :id="titleId" class="base-dialog__title">{{ props.title }}</h2>
      <base-button v-if="!props.busy" icon="X" variant="icon" aria-label="关闭对话框" @click="isOpen = false" />
    </header>
    <div class="base-dialog__body"><slot /></div>
    <footer v-if="$slots.footer" class="base-dialog__footer"><slot name="footer" /></footer>
  </dialog>
</template>

<script setup lang="ts">
const isOpen = defineModel<boolean>({ required: true });

/**
 * 原生模态对话框由浏览器隔离焦点、响应 Esc 并在关闭时恢复触发器焦点。
 */
interface Props {
  /**
   * 可见标题同时作为对话框的无障碍名称。
   */
  title: string;
  /**
   * 提交中禁止意外关闭。
   */
  busy?: boolean;
}

const props = defineProps<Props>();

const titleId = useId();
const dialogRef = useTemplateRef<HTMLDialogElement>('dialogRef');
let clickPosition: { x: number; y: number; time: number } | undefined;

const handleClick = ({ clientX, clientY, detail }: MouseEvent): void => {
  if (dialogRef.value?.open) return;
  clickPosition = detail ? { x: clientX, y: clientY, time: performance.now() } : undefined;
};

const openDialog = (dialog: HTMLDialogElement): void => {
  // 与 Naive UI 一样，只在点击后的 64ms 内使用点击位置，其余情况从中心展开。
  const origin = clickPosition && performance.now() - clickPosition.time < 64 ? clickPosition : undefined;
  clickPosition = undefined;
  dialog.showModal();
  dialog.style.transformOrigin = origin ? `${origin.x - dialog.offsetLeft}px ${origin.y - dialog.offsetTop}px` : '';
};

const handleClose = (): void => {
  if (!dialogRef.value?.open) isOpen.value = false;
};

watchEffect(
  () => {
    const dialog = dialogRef.value;
    if (!dialog || dialog.open === isOpen.value) return;
    if (isOpen.value) openDialog(dialog);
    else dialog.close();
  },
  { flush: 'post' }
);

onMounted(() => document.addEventListener('click', handleClick, true));

onBeforeUnmount(() => document.removeEventListener('click', handleClick, true));
</script>

<style lang="scss" src="./index.scss" scoped></style>
