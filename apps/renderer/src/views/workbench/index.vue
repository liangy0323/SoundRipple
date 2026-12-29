<template>
  <section class="page-workspace" aria-label="工作台">
    <base-scrollbar>
      <div class="page-content">
        <section class="page-workspace__section">
          <header class="page-workspace__section-head">
            <h2>快捷入口</h2>
          </header>
          <creation-entries @choose="handleEntry" />
        </section>

        <section class="page-workspace__section">
          <header class="page-workspace__section-head">
            <h2>最近创作</h2>
            <button
              v-if="recentEpisodes.length"
              type="button"
              class="page-workspace__more"
              @click="router.push({ name: 'dramas' })"
            >
              查看全部<base-icon icon="ChevronRight" :size="15" />
            </button>
          </header>
          <div v-if="recentEpisodes.length" class="page-workspace__grid">
            <recent-card
              v-for="item in recentEpisodes"
              :key="item.id"
              v-model:playing="playing"
              :episode="item"
              @open="router.push({ name: 'episode', params: { dramaId: item.dramaId, episodeId: item.id } })"
            />
          </div>
          <sound-empty
            v-else
            class="page-workspace__empty"
            :size="144"
            :title="dramas.length ? '还没有最近编辑的剧集' : '还没有作品'"
            :description="dramas.length ? undefined : '从整本原稿或一集剧本开始，制作你的第一部有声剧。'"
          >
            <base-button v-if="dramas.length" variant="ghost" @click="router.push({ name: 'dramas' })"
              >查看有声剧</base-button
            >
          </sound-empty>
        </section>

        <section class="page-workspace__section">
          <header class="page-workspace__section-head">
            <h2>工作室概况</h2>
          </header>
          <studio-overview :dramas="dramas" :activity="activity" :voice-count="voices.length" />
        </section>
      </div>
    </base-scrollbar>
  </section>
</template>

<script setup lang="ts">
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import CreationEntries from '@/components/business/creation-entries/index.vue';
import RecentCard from './components/recent-card/index.vue';
import StudioOverview from './components/studio-overview/index.vue';
import { useStudioStore } from '@/stores';
import type { CreationMode } from '@/types';

const router = useRouter();
const studio = useStudioStore();
const { dramas, recentEpisodes, activity, voices } = storeToRefs(studio);
const { openWork } = studio;
const playing = ref('');

const handleEntry = (id: CreationMode | 'voices'): void => {
  playing.value = '';
  if (id === 'voices') void router.push({ name: 'voices' });
  else openWork(id);
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
