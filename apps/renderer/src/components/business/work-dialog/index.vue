<template>
  <base-dialog v-model="isOpen" :title="heading" :class="{ 'work-dialog--import': mode !== 'new' }">
    <div class="work-dialog">
      <template v-if="mode === 'new'">
        <label for="work-title">作品名称</label>
        <base-input id="work-title" v-model="name" placeholder="输入作品名称" maxlength="60" autofocus clearable />
        <span>选择封面</span>
        <div class="work-dialog__covers">
          <label v-for="(preset, key) in COVER_PRESETS" :key="key" class="work-dialog__choice">
            <input v-model="cover" type="radio" :name="group" :value="key" :aria-label="preset.name" />
            <novel-cover :title="name" :cover="key" />
            <base-icon v-if="cover === key" class="work-dialog__check" icon="Check" :size="20" />
          </label>
          <label v-if="custom" class="work-dialog__choice">
            <input v-model="cover" type="radio" :name="group" value="custom" aria-label="自定义封面" />
            <novel-cover :title="name" :cover="custom" />
            <base-icon v-if="cover === 'custom'" class="work-dialog__check" icon="Check" :size="20" />
          </label>
          <image-upload v-slot="{ choose }" @change="handleCover">
            <button type="button" :class="custom ? 'work-dialog__replace' : 'work-dialog__upload'" @click="choose">
              <base-icon :icon="custom ? 'ImagePlus' : 'Upload'" :size="custom ? 14 : 21" />
              {{ custom ? '更换图片' : '上传封面' }}
            </button>
          </image-upload>
        </div>
      </template>
      <div v-else-if="drama" class="work-dialog__target">
        <novel-cover class="work-dialog__thumbnail" :title="drama.dramaTitle" :cover="drama.cover" />
        {{ mode === 'book' ? '导入至' : '添加至' }}
        <strong :title="drama.dramaTitle">{{ drama.dramaTitle }}</strong>
      </div>
      <template v-if="mode === 'single'">
        <label for="episode-name">单集标题（选填）</label>
        <base-input id="episode-name" v-model="draft.title" maxlength="60" :placeholder="episodeNumber" clearable />
        <base-segmented v-model="source" :options="sources" aria-label="单集原稿来源" class="work-dialog__sources">
          <template #default="{ option }">
            <base-icon :icon="option.value === 'paste' ? 'FileText' : 'Upload'" :size="15" />{{ option.label }}
          </template>
        </base-segmented>
        <div v-show="source === 'paste'" class="base-field work-dialog__paste">
          <base-textarea
            id="work-script"
            v-model="pasted.script"
            class="work-dialog__script"
            aria-label="单集原稿"
            placeholder="在这里粘贴原稿…"
          />
          <small class="work-dialog__count">{{ characterCount }} 字</small>
        </div>
      </template>
      <manuscript-upload
        v-if="mode !== 'new'"
        v-show="source === 'file'"
        :key="fileKey"
        v-model="imported.script"
        :single="mode === 'single'"
        @original="original = $event"
        @title="handleTitle"
        @book="book = $event"
      />
      <small v-else>{{ local ? '作品保存在本机。' : '预览内容仅在本次会话中保留。' }}</small>
    </div>
    <template #footer>
      <span v-if="mode !== 'new'" class="work-dialog__note">
        <base-icon icon="Info" :size="14" />{{
          !local
            ? '原稿仅在本次会话中保留'
            : mode === 'single' && settings.isLlmReady
              ? '将发送本集给 AI 提取正文，可能计费'
              : '原稿保存在本机'
        }}
      </span>
      <base-button @click="isOpen = false">取消</base-button>
      <base-button variant="primary" :disabled="!canSave || studio.saving" @click="handleSave">{{
        submitLabel
      }}</base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import ImageUpload from '@/components/business/image-upload/index.vue';
import NovelCover from '@/components/business/novel-cover/index.vue';
import ManuscriptUpload from './manuscript-upload/index.vue';
import { COVER_PRESETS } from '@/constants';
import { useStudioStore, useSettingsStore } from '@/stores';
import type { BookManuscript, CoverPreset, Drama } from '@/types';

const router = useRouter();
const studio = useStudioStore();
const settings = useSettingsStore();
const { isWorkOpen: isOpen, mode, editing: drama } = storeToRefs(studio);
const { updateDrama } = studio;

const group = useId();
const sources = [
  { value: 'paste', label: '粘贴原稿' },
  { value: 'file', label: '导入文件' },
];
const name = ref('');
const cover = ref<CoverPreset | 'custom'>('door');
const custom = shallowRef<Blob>();
const source = ref('paste');
const pasted = ref({ title: '', script: '' });
const imported = ref({ title: '', script: '' });
const local = studio.isDesktop;
const original = shallowRef<File>();
const book = shallowRef<BookManuscript>();
const fileKey = ref(0);
let suggestedTitle = '';

const draft = computed(() => (source.value === 'paste' ? pasted.value : imported.value));
const characterCount = computed(() => pasted.value.script.replace(/\s/g, '').length.toLocaleString());
const episodeNumber = computed(() => '第' + ((drama.value?.episodes.length ?? 0) + 1) + '集');
const heading = computed(() => {
  if (mode.value === 'book') return '整本导入';
  if (mode.value === 'single') return '添加单集';
  return drama.value ? '编辑作品' : '新建作品';
});
const submitLabel = computed(() => {
  if (mode.value === 'book') return '导入原稿';
  if (mode.value === 'single') return '添加单集';
  return drama.value ? '保存' : '创建';
});
const canSave = computed(() => name.value.trim() && (mode.value === 'new' || draft.value.script.trim()));

const handleCover = (image: Blob): void => {
  custom.value = image;
  cover.value = 'custom';
};

const handleTitle = (title: string): void => {
  if (mode.value !== 'single') return;
  if (imported.value.title.trim() && imported.value.title !== suggestedTitle) return;
  suggestedTitle = title.slice(0, 60);
  imported.value.title = suggestedTitle;
};

const handleSave = async (): Promise<void> => {
  if (!canSave.value) return;
  const draftWork: Drama = {
    ...(drama.value ?? { id: crypto.randomUUID(), episodes: [], characters: [] }),
    dramaTitle: name.value.trim(),
    cover: cover.value === 'custom' ? (custom.value ?? 'door') : cover.value,
    edited: '刚刚编辑',
  };
  if (mode.value === 'book') {
    if (!book.value || draftWork.manuscript || draftWork.episodes.length) return;
    draftWork.manuscript = book.value;
  }
  if (mode.value === 'single') {
    const id = crypto.randomUUID();
    const title = draft.value.title.trim();
    const episodeTitle = title ? episodeNumber.value + ' · ' + title : episodeNumber.value;
    draftWork.episodes = [...draftWork.episodes, { id, episodeTitle, script: draft.value.script }];
    draftWork.latestId = id;
  }
  const item = await updateDrama(
    draftWork,
    mode.value === 'single' && source.value === 'file' ? original.value : undefined
  );
  if (!item) return;
  if (mode.value === 'book') {
    void router.push({ name: 'chapter-review', params: { dramaId: item.id } });
  } else if (mode.value === 'single' && item.latestId) {
    void router.push({
      name: 'episode',
      params: { dramaId: item.id, episodeId: item.latestId },
      query: { from: 'drama' },
    });
  } else if (!drama.value) {
    void router.push({ name: 'drama-detail', params: { dramaId: item.id } });
  }
  isOpen.value = false;
};

watch(isOpen, (open) => {
  if (!open) return;
  original.value = undefined;
  book.value = undefined;
  fileKey.value++;
  name.value = drama.value?.dramaTitle ?? '';
  const saved = drama.value?.cover ?? 'door';
  cover.value = typeof saved === 'string' ? saved : 'custom';
  custom.value = typeof saved === 'string' ? undefined : saved;
  source.value = mode.value === 'book' ? 'file' : 'paste';
  pasted.value = { title: '', script: '' };
  imported.value = { title: '', script: '' };
  suggestedTitle = '';
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
