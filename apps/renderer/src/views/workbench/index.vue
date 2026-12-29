<template>
  <section ref="scrollRef" class="workbench" aria-label="创作工作区">
    <div class="workbench__body">
      <header v-if="!isHome" class="workbench__header">
        <h1>
          {{ selected?.dramaTitle ?? '有声剧' }}<small v-if="current === 'dramas'">共 {{ dramas.length }} 部</small>
        </h1>
        <base-button v-if="current === 'dramas'" variant="primary" icon="Plus" @click="handleCreate('new')">
          新建作品
        </base-button>
        <base-button v-else variant="ghost" @click="current = backToList ? 'dramas' : 'home'">
          {{ backToList ? '返回有声剧' : '返回工作台' }}
        </base-button>
      </header>

      <template v-if="isHome">
        <section class="workbench__section">
          <header class="workbench__section-head">
            <h2>快捷入口</h2>
          </header>
          <div class="workbench__grid">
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
        </section>

        <section class="workbench__section">
          <header class="workbench__section-head">
            <h2>最近创作</h2>
            <button
              v-if="props.recentEpisodes.length"
              type="button"
              class="workbench__more"
              @click="current = 'dramas'"
            >
              查看全部<base-icon icon="ChevronRight" :size="15" />
            </button>
          </header>
          <div v-if="props.recentEpisodes.length" class="workbench__grid">
            <recent-card
              v-for="item in props.recentEpisodes"
              :key="item.id"
              v-model:playing="playing"
              :episode="item"
              @open="current = 'episode:' + item.id"
            />
          </div>
          <div v-else class="workbench__empty">
            <base-icon icon="Headphones" :size="30" />
            <template v-if="dramas.length">
              <strong>还没有最近编辑的剧集</strong>
              <base-button variant="ghost" @click="current = 'dramas'">查看有声剧</base-button>
            </template>
            <strong v-else>还没有作品</strong>
            <span v-if="!dramas.length">从整本原稿或一集剧本开始，制作你的第一部有声剧。</span>
          </div>
        </section>

        <section class="workbench__section">
          <header class="workbench__section-head">
            <h2>工作室概况</h2>
          </header>
          <studio-overview :dramas="dramas" :activity="props.activity" :voice-count="props.voiceCount" />
        </section>
      </template>

      <drama-list
        v-else-if="current === 'dramas'"
        :dramas="dramas"
        @edit="handleCreate('new', $event)"
        @remove="handleRemove"
        @open="handleOpenDrama"
      />

      <section v-else-if="selected?.latest" class="workbench__draft">
        <div class="workbench__subject">
          <novel-cover class="workbench__cover" :cover="selected.cover" :title="selected.dramaTitle" />
          <h2>{{ selected.latest.episodeTitle }}</h2>
          <base-button variant="ghost" @click="handleCreate('new', selected)">编辑作品</base-button>
        </div>
        <label for="episode-script">原稿</label>
        <base-textarea
          id="episode-script"
          :model-value="selected.latest.script ?? ''"
          :rows="14"
          placeholder="粘贴这一集的原稿…"
          @update:model-value="handleScript"
        />
        <small>原稿仅在本次预览中保留。</small>
      </section>
    </div>
    <work-dialog v-model="isOpen" :mode="mode" :drama="editing" @save="handleSave" />
  </section>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import DramaList from './components/drama-list/index.vue';
import RecentCard from './components/recent-card/index.vue';
import StudioOverview from './components/studio-overview/index.vue';
import WorkDialog from './components/work-dialog/index.vue';
import type { CreationActivity, CreationMode, Drama, RecentEpisode } from '@/types';
import book from '@/assets/images/workbench/book.png';
import episode from '@/assets/images/workbench/episode.png';
import voice from '@/assets/images/workbench/voice.png';

const current = defineModel<string>('current', { required: true });
const dramas = defineModel<readonly Drama[]>('dramas', { required: true });

/**
 * 侧栏与工作台共用单集选择，概况单独接收创作记录。
 */
interface Props {
  /**
   * 与侧栏一致的最近三个编辑入口。
   */
  recentEpisodes: readonly RecentEpisode[];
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
const editing = shallowRef<Drama>();
const backToList = ref(false);
const isOpen = ref(false);

const isHome = computed(() => current.value === 'home');
const findDrama = (episodeId: string): Drama | undefined => dramas.value.find((item) => item.latest?.id === episodeId);
const selected = computed(() =>
  current.value.startsWith('episode:') ? findDrama(current.value.slice('episode:'.length)) : undefined
);

const handleCreate = (next: CreationMode, item?: Drama): void => {
  playing.value = '';
  mode.value = next;
  editing.value = item;
  isOpen.value = true;
};

const handleEntry = (id: (typeof entries)[number]['id']): void => {
  if (id === 'voices') current.value = id;
  else handleCreate(id);
};

const handleOpenDrama = (item: Drama): void => {
  if (item.latest) current.value = 'episode:' + item.latest.id;
  else handleCreate('single', item);
};

const updateRecent = (item: Drama): void => {
  dramas.value = [item, ...dramas.value.filter((row) => row.id !== item.id)];
};

const handleSave = (item: Drama): void => {
  updateRecent(item);
  if (mode.value !== 'new' && item.latest) current.value = 'episode:' + item.latest.id;
  else if (!editing.value) current.value = 'dramas';
};

const handleRemove = (id: string): void => {
  dramas.value = dramas.value.filter((item) => item.id !== id);
  if (editing.value?.id === id) editing.value = undefined;
};

const handleScript = (script: string): void => {
  const item = selected.value;
  if (item?.latest) updateRecent({ ...item, latest: { ...item.latest, script }, edited: '刚刚编辑' });
};

watch(current, (next, previous) => {
  backToList.value = previous === 'dramas' && next.startsWith('episode:');
  playing.value = '';
  scrollRef.value?.scrollTo(0, 0);
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
