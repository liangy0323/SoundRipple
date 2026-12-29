<template>
  <section ref="scrollRef" class="workbench" aria-label="创作工作区">
    <div class="workbench__body">
      <header class="workbench__header">
        <h1>{{ heading }}</h1>
        <base-button v-if="isHome || current === 'dramas'" variant="primary" icon="Plus" @click="handleCreate('new')">
          新建作品
        </base-button>
        <base-button v-else variant="ghost" @click="current = 'home'">返回工作台</base-button>
      </header>

      <div v-if="isHome" class="workbench__grid workbench__entries">
        <button
          v-for="entry in entries"
          :key="entry.id"
          class="workbench__entry"
          :class="'workbench__entry--' + entry.id"
          type="button"
          @click="handleEntry(entry.id)"
        >
          <img :src="entry.art" alt="" draggable="false" />
          <span class="workbench__entry-copy">
            <strong>{{ entry.name }}</strong>
            <span>{{ entry.action }}<base-icon icon="ArrowUpRight" :size="15" /></span>
          </span>
        </button>
      </div>

      <template v-if="isHome || current === 'dramas'">
        <div v-if="isHome && visibleEpisodes.length" class="workbench__section">
          <h2>最近创作</h2>
          <button type="button" class="workbench__more" @click="current = 'dramas'">
            查看全部<base-icon icon="ChevronRight" :size="15" />
          </button>
        </div>
        <div v-if="visibleEpisodes.length" class="workbench__grid">
          <recent-card
            v-for="item in visibleEpisodes"
            :key="item.id"
            v-model:playing="playing"
            :episode="item"
            @open="current = 'episode:' + item.id"
            @edit="handleCreate('new', item)"
          />
        </div>
        <div v-else class="workbench__empty">
          <base-icon icon="Headphones" :size="30" />
          <strong>还没有作品</strong>
          <span>从整本原稿或一集剧本开始，制作你的第一部有声剧。</span>
        </div>

        <template v-if="isHome && episodes.length">
          <div class="workbench__section"><h2>工作室概况</h2></div>
          <studio-overview :episodes="episodes" :activity="props.activity" :voice-count="props.voiceCount" />
        </template>
      </template>

      <section v-else-if="selected" class="workbench__draft">
        <div class="workbench__subject">
          <novel-cover class="workbench__cover" :cover="selected.cover" :title="selected.dramaTitle" />
          <h2>{{ selected.episodeTitle }}</h2>
          <base-button variant="ghost" @click="handleCreate('new', selected)">编辑作品</base-button>
        </div>
        <label for="episode-script">原稿</label>
        <base-textarea
          id="episode-script"
          :model-value="selected.script ?? ''"
          :rows="14"
          placeholder="粘贴这一集的原稿…"
          @update:model-value="handleScript"
        />
        <small>原稿仅在本次预览中保留。</small>
      </section>
    </div>
    <work-dialog v-model="isOpen" :mode="mode" :episode="editing" @save="handleSave" />
  </section>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import RecentCard from './components/recent-card/index.vue';
import StudioOverview from './components/studio-overview/index.vue';
import WorkDialog from './components/work-dialog/index.vue';
import type { CreationActivity, CreationMode, RecentEpisode } from '@/types';
import book from '@/assets/images/workbench/book.png';
import episode from '@/assets/images/workbench/episode.png';
import voice from '@/assets/images/workbench/voice.png';

const current = defineModel<string>('current', { required: true });
const episodes = defineModel<readonly RecentEpisode[]>('episodes', { required: true });

/**
 * 侧栏与工作台共用单集选择，概况单独接收创作记录。
 */
interface Props {
  /**
   * 本地自然日对应的编辑次数。
   */
  activity: CreationActivity;
  /**
   * 工作室已保存的音色数量。
   */
  voiceCount: number;
}

const props = defineProps<Props>();

const entries = [
  { id: 'book', name: '整本导入', action: '导入原稿', art: book },
  { id: 'single', name: '单集制作', action: '开始制作', art: episode },
  { id: 'voices', name: '我的音色', action: '浏览音色', art: voice },
] as const;

const scrollRef = useTemplateRef<HTMLElement>('scrollRef');
const playing = ref('');
const mode = ref<CreationMode>('new');
const editing = shallowRef<RecentEpisode>();
const isOpen = ref(false);

const isHome = computed(() => current.value === 'home');
const visibleEpisodes = computed(() => (isHome.value ? episodes.value.slice(0, 3) : episodes.value));
const selected = computed(() => episodes.value.find((item) => 'episode:' + item.id === current.value));
const heading = computed(() => selected.value?.dramaTitle ?? (isHome.value ? '工作台' : '有声剧'));

const handleCreate = (next: CreationMode, item?: RecentEpisode): void => {
  playing.value = '';
  mode.value = next;
  editing.value = item;
  isOpen.value = true;
};

const handleEntry = (id: (typeof entries)[number]['id']): void => {
  if (id === 'voices') current.value = id;
  else handleCreate(id);
};

const updateRecent = (item: RecentEpisode): void => {
  episodes.value = [item, ...episodes.value.filter((row) => row.id !== item.id)];
};

const handleSave = (item: RecentEpisode): void => {
  updateRecent(item);
  if (mode.value !== 'new') current.value = 'episode:' + item.id;
};

const handleScript = (script: string): void => {
  if (selected.value) updateRecent({ ...selected.value, script, edited: '刚刚编辑' });
};

watch(current, () => {
  playing.value = '';
  scrollRef.value?.scrollTo(0, 0);
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
