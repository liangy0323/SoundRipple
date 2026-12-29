<template>
  <base-dialog v-model="isOpen" :title="heading">
    <div class="work-dialog">
      <label for="work-title">作品名称</label>
      <base-input id="work-title" v-model="name" placeholder="输入作品名称" maxlength="60" autofocus clearable />
      <span>选择封面</span>
      <div class="work-dialog__covers" role="radiogroup" aria-label="选择封面">
        <label v-for="(preset, key) in COVER_PRESETS" :key="key" class="work-dialog__choice">
          <input v-model="cover" type="radio" :name="group" :value="key" :aria-label="preset.name" />
          <novel-cover :title="name" :cover="key" />
          <base-icon v-if="cover === key" class="work-dialog__check" icon="Check" :size="20" />
        </label>
      </div>
      <template v-if="props.mode === 'book'">
        <label for="work-file">原稿文件</label>
        <input id="work-file" :key="fileKey" type="file" accept=".txt,text/plain" @change="handleImport" />
        <span v-if="error" class="base-field-error" role="alert">{{ error }}</span>
      </template>
      <template v-if="props.mode === 'single'">
        <label for="work-script">单集原稿</label>
        <base-textarea id="work-script" v-model="script" placeholder="在这里粘贴原稿…" />
      </template>
      <small>预览内容仅在本次会话中保留。</small>
    </div>
    <template #footer>
      <base-button @click="isOpen = false">取消</base-button>
      <base-button variant="primary" :disabled="!canSave" @click="handleSave">{{
        props.drama ? '保存' : '创建'
      }}</base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import { COVER_PRESETS } from '@/constants';
import type { CoverPreset, CreationMode, Drama } from '@/types';

const isOpen = defineModel<boolean>({ required: true });

/**
 * 复用作品名称、封面和原稿采集，暂存于当前会话。
 */
interface Props {
  /**
   * 创建入口决定是否需要文件或单集原稿。
   */
  mode: CreationMode;
  /**
   * 编辑资料或向空作品添加首集时保留作品身份。
   */
  drama?: Drama;
}

const props = defineProps<Props>();

/**
 * 校验完成后将新的工作台记录交给父层。
 */
interface Emits {
  /**
   * 提交作品摘要，空作品不生成第一集。
   */
  save: [drama: Drama];
}

const emits = defineEmits<Emits>();

const group = useId();
const name = ref('');
const cover = ref<CoverPreset>('door');
const script = ref('');
const fileKey = ref(0);
const error = ref('');

const heading = computed(() =>
  props.drama
    ? props.mode === 'single'
      ? '添加首集'
      : '编辑作品'
    : { new: '新建作品', book: '整本导入', single: '单集制作' }[props.mode]
);
const canSave = computed(() => name.value.trim() && (props.mode === 'new' || script.value.trim()));

const handleImport = async (event: Event): Promise<void> => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const key = fileKey.value;
  script.value = '';
  error.value = '';
  if (!file) return;
  try {
    const content = await file.text();
    if (key !== fileKey.value || input.files?.[0] !== file) return;
    if (!content.trim()) {
      error.value = '文件为空，请重新选择。';
      return;
    }
    script.value = content;
    if (!name.value.trim()) name.value = file.name.replace(/\.txt$/i, '').slice(0, 60);
  } catch {
    if (key === fileKey.value && input.files?.[0] === file) error.value = '读取原稿失败，请重试。';
  }
};

const handleSave = (): void => {
  if (!canSave.value) return;
  const item: Drama = {
    id: props.drama?.id ?? crypto.randomUUID(),
    episodeCount: props.drama?.episodeCount ?? 0,
    completedCount: props.drama?.completedCount ?? 0,
    latest: props.drama?.latest,
    dramaTitle: name.value.trim(),
    cover: cover.value,
    edited: '刚刚编辑',
  };
  if (props.mode !== 'new') {
    item.episodeCount = props.mode === 'single' ? 1 : 0;
    item.latest = {
      id: crypto.randomUUID(),
      episodeTitle: props.mode === 'book' ? '原稿 · 待分集' : '第一集',
      script: script.value,
    };
  }
  emits('save', item);
  isOpen.value = false;
};

watch(isOpen, (open) => {
  if (!open) return;
  fileKey.value++;
  name.value = props.drama?.dramaTitle ?? '';
  cover.value = props.drama?.cover ?? 'door';
  script.value = '';
  error.value = '';
});
</script>

<style lang="scss" scoped>
.work-dialog {
  display: grid;
  gap: 10px;
  &__covers {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14px;
    padding: 3px;
  }
  &__choice {
    position: relative;
    border-radius: var(--radius-md);
    cursor: pointer;
    &:has(:checked) {
      outline: 2px solid var(--color-primary);
      outline-offset: 2px;
    }
    &:has(:focus-visible) {
      outline: var(--outline-focus);
      outline-offset: 3px;
    }
    input {
      position: absolute;
      inset: 0;
      opacity: 0;
      margin: 0;
      cursor: pointer;
    }
  }
  &__check {
    position: absolute;
    top: 4px;
    right: 4px;
    border-radius: var(--radius-sm);
    padding: 2px;
    color: var(--color-primary-contrast);
    background: var(--color-primary-solid);
  }
  small {
    font-size: var(--font-size-sm);
    color: var(--text-muted);
  }
}
</style>
