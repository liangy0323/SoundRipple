<template>
  <label
    class="manuscript-upload"
    :title="file?.name"
    :class="{ 'manuscript-upload--dragging': dragging, 'manuscript-upload--error': error }"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="handleFiles($event.dataTransfer?.files)"
  >
    <input
      id="work-file"
      type="file"
      :accept="extensions.join(',')"
      :aria-label="'选择原稿，支持 ' + formats"
      @change="handleChange"
    />
    <svg class="manuscript-upload__art" viewBox="0 0 120 88" fill="none" aria-hidden="true">
      <defs>
        <linearGradient :id="gradient" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="var(--color-mint)" />
          <stop offset="1" stop-color="var(--color-primary-dark-4)" />
        </linearGradient>
      </defs>
      <ellipse cx="60" cy="77" rx="39" ry="4" fill="currentColor" opacity=".1" />
      <path d="M23 27q0-6 6-6h17l8 7h34q6 0 6 6v36H28Z" fill="currentColor" />
      <g transform="rotate(-10 58 42)">
        <rect x="35" y="10" width="46" height="54" rx="5" fill="var(--color-primary-light-6)" />
      </g>
      <g transform="rotate(7 63 42)">
        <rect
          x="39"
          y="8"
          width="46"
          height="56"
          rx="5"
          fill="var(--color-white)"
          stroke="var(--color-primary-light-6)"
        />
        <path
          d="M47 18h14m-14 7h30m-30 6h25"
          stroke="var(--color-primary-light-4)"
          stroke-width="2.5"
          stroke-linecap="round"
        />
      </g>
      <path d="M25 38h70q5 0 4 6l-5 25q-1 5-7 5H33q-6 0-7-5l-6-25q-1-6 5-6Z" :fill="'url(#' + gradient + ')'" />
      <path
        d="M46 55v3m5-7v11m5-16v20m5-14v9m5-13v16m5-11v6"
        stroke="var(--color-white)"
        stroke-linecap="round"
        stroke-width="2.6"
      />
      <circle cx="91" cy="66" r="13" fill="var(--bg-floating)" />
      <path
        :d="script ? 'M85 66l4 4 8-8' : 'M91 72V60m-5 5 5-5 5 5'"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    <span class="manuscript-upload__title" aria-live="polite">
      <template v-if="dragging">松开以读取原稿</template>
      <template v-else-if="file">{{ file.name }}</template>
      <template v-else><b>点击选择文件</b> 或拖放原稿到这里</template>
    </span>
    <span v-if="error" class="manuscript-upload__error" role="alert">{{ error }}</span>
    <span v-else-if="script && file">{{ size }} · <b>重新选择</b></span>
    <span v-else-if="file">正在读取原稿…</span>
    <span v-else>支持 {{ formats }}，{{ props.single ? '整个文件作为一集' : '每次导入一个文件' }}</span>
  </label>
</template>

<script setup lang="ts">
import type { BookManuscript } from '@/types';
import { detectHeadings } from '@/utils';
import { readDocx } from './read-docx';
import { decodeManuscript } from './read-text';

const script = defineModel<string>({ required: true });

/**
 * 整本导入与添加单集共用文件读取和校验。
 */
interface Props {
  /**
   * 单集模式提示用户不会按章节拆分。
   */
  single?: boolean;
}

const props = defineProps<Props>();

/**
 * 从原稿文件名提取作品或单集的默认名称。
 */
interface Emits {
  /**
   * 已去除扩展名的文件名。
   */
  title: [name: string];
  /**
   * 单集保留导入时的文件副本。
   */
  original: [file: File];
  /**
   * 整本导入保留源文件和可校对的章节位置。
   */
  book: [value: BookManuscript];
}

const emits = defineEmits<Emits>();

const extensions = ['.txt', '.docx', '.md'];
const formats = 'TXT、DOCX、Markdown（.md）';
const gradient = useId();
const file = shallowRef<File>();
const dragging = ref(false);
const error = ref('');

const size = computed(() => {
  const bytes = file.value?.size ?? 0;
  if (bytes < 1024) return bytes + ' B';
  return bytes < 1024 ** 2 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1024 ** 2).toFixed(1) + ' MB';
});

const handleFiles = async (files?: FileList | null): Promise<void> => {
  dragging.value = false;
  if (!files?.length) return;
  const next = files[0];
  script.value = '';
  file.value = undefined;
  error.value = '';
  if (files.length !== 1) {
    error.value = '每次只能导入一个文件';
    return;
  }
  const dot = next.name.lastIndexOf('.');
  const extension = next.name.slice(dot).toLowerCase();
  if (!extensions.includes(extension)) {
    error.value = '请选择 ' + formats + ' 格式的原稿';
    return;
  }

  file.value = next;
  try {
    const { text: content, outline } =
      extension === '.docx'
        ? await readDocx(next)
        : { text: decodeManuscript(new Uint8Array(await next.arrayBuffer())), outline: undefined };
    // 换稿后忽略上一次读取的结果。
    if (file.value !== next) return;
    if (content === undefined) {
      error.value = '无法识别原稿编码，请确认正文无乱码并另存为 UTF-8 后重试';
      file.value = undefined;
      return;
    }
    if (!content.trim()) {
      error.value = '原稿为空，请重新选择';
      file.value = undefined;
      return;
    }
    if (props.single) emits('original', next);
    else {
      emits('book', { file: next, text: content, headings: detectHeadings(content, outline), confirmed: false });
    }
    script.value = content;
    emits('title', next.name.slice(0, dot));
  } catch {
    if (file.value !== next) return;
    error.value = '无法读取原稿，请重新选择';
    file.value = undefined;
  }
};

const handleChange = (event: Event): void => {
  const input = event.target as HTMLInputElement;
  void handleFiles(input.files);
  input.value = '';
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
