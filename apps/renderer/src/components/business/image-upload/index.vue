<template>
  <slot :choose="handleSelect" />
  <input ref="inputRef" type="file" hidden accept="image/jpeg,image/png,image/webp" @change="handleFile" />
  <base-dialog v-model="isOpen" title="裁剪图片">
    <div class="image-upload__stage">
      <img v-if="url" :key="url" ref="imageRef" :src="url" alt="待裁剪的图片" />
      <span v-if="error" class="image-upload__error" role="alert">{{ error }}</span>
      <base-loading v-else-if="!ready" />
    </div>
    <div class="image-upload__tools">
      <base-button
        variant="icon"
        icon="ZoomOut"
        title="缩小"
        aria-label="缩小"
        :disabled="!ready"
        @click="cropper?.zoom(-0.15)"
      />
      <base-button
        variant="icon"
        icon="ZoomIn"
        title="放大"
        aria-label="放大"
        :disabled="!ready"
        @click="cropper?.zoom(0.15)"
      />
      <base-button
        variant="icon"
        icon="RotateCw"
        title="向右旋转"
        aria-label="向右旋转"
        :disabled="!ready"
        @click="cropper?.rotate(90)"
      />
      <base-button variant="ghost" icon="RotateCcw" :disabled="!ready" @click="cropper?.reset()">重置</base-button>
    </div>
    <p class="image-upload__hint">拖动图片调整位置，滚轮缩放，按 1:1 裁剪</p>
    <template #footer>
      <base-button variant="ghost" @click="handleSelect">重新选择</base-button>
      <base-button @click="isOpen = false">取消</base-button>
      <base-button variant="primary" :disabled="!ready" :loading="saving" @click="handleConfirm">确认裁剪</base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import type Cropper from 'cropperjs';
import { useObjectUrl } from '@/composables';

/**
 * 只处理本地选图与方形裁剪，存储方式由使用方决定。
 */
interface Emits {
  /**
   * 用户确认后返回裁剪结果，取消和解码失败不会覆盖原图。
   */
  change: [image: Blob];
}

const emits = defineEmits<Emits>();

defineSlots<{
  /**
   * 宿主可以使用自己的选图入口，调用 choose 打开本地文件选择器。
   */
  default(props: { choose: () => void }): unknown;
}>();

const inputRef = useTemplateRef<HTMLInputElement>('inputRef');
const imageRef = useTemplateRef<HTMLImageElement>('imageRef');
const file = shallowRef<File>();
const isOpen = ref(false);
const ready = ref(false);
const saving = ref(false);
const error = ref('');
const url = useObjectUrl(() => file.value);
let cropper: Cropper | undefined;

const handleSelect = (): void => inputRef.value?.click();

const handleFile = (event: Event): void => {
  const input = event.target as HTMLInputElement;
  const next = input.files?.[0];
  input.value = '';
  if (!next) return;
  isOpen.value = true;
  file.value = next;
};

const handleConfirm = async (): Promise<void> => {
  if (!cropper || !ready.value || saving.value) return;
  const instance = cropper;
  saving.value = true;
  try {
    // 限制会话内封面占用，不放大低分辨率图片。
    const size = Math.min(1024, Math.max(1, Math.round(instance.getData().width)));
    const canvas = instance.getCroppedCanvas({ width: size, height: size, imageSmoothingQuality: 'high' });
    const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.94));
    if (instance !== cropper || !isOpen.value) return;
    if (!image) throw new Error('图片编码失败');
    emits('change', image);
    isOpen.value = false;
  } catch {
    if (instance === cropper) error.value = '裁剪失败，请重新选择图片。';
  } finally {
    if (instance === cropper) saving.value = false;
  }
};

watch(isOpen, (open) => {
  if (!open) file.value = undefined;
});

// 弹窗可见后再量取裁剪区域。重新选图或关闭时丢弃上一次解码结果。
watch(
  url,
  async (src, _, onCleanup) => {
    const image = imageRef.value;
    if (!src || !image) return;
    error.value = '';
    onCleanup(() => {
      cropper?.destroy();
      cropper = undefined;
      ready.value = false;
      saving.value = false;
    });

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.value?.type ?? '')) {
      error.value = '请选择 JPG、PNG 或 WebP 图片。';
      return;
    }

    try {
      const [{ default: Cropper }] = await Promise.all([import('cropperjs'), image.decode()]);
      if (url.value !== src || !isOpen.value) return;
      cropper = new Cropper(image, {
        aspectRatio: 1,
        viewMode: 3,
        dragMode: 'move',
        autoCropArea: 1,
        cropBoxMovable: false,
        cropBoxResizable: false,
        toggleDragModeOnDblclick: false,
        checkOrientation: false,
        background: false,
        ready: () => {
          if (url.value === src) ready.value = true;
        },
      });
    } catch {
      if (url.value === src) error.value = '无法读取图片，请重新选择。';
    }
  },
  { flush: 'post' }
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
