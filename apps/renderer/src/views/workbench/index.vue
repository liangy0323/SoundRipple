<template>
  <section class="page-workspace" aria-label="工作台">
    <base-scrollbar>
      <div class="page-content">
        <section class="page-workspace__section">
          <header class="page-workspace__section-head">
            <h2>快捷入口</h2>
          </header>
          <creation-entries illustrated @create="handleCreate" />
        </section>

        <section class="page-workspace__section">
          <header class="page-workspace__section-head">
            <h2>最近创作</h2>
            <button
              v-if="recentEpisodes.length || unavailableDramas.length"
              type="button"
              class="page-workspace__more"
              @click="router.push({ name: 'dramas' })"
            >
              <template v-if="unavailableDramas.length">
                <base-icon icon="CircleAlert" :size="15" />{{ unavailableDramas.length }} 部作品需检查附件
              </template>
              <template v-else>查看全部</template>
              <base-icon icon="ChevronRight" :size="15" />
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
            :title="dramaCount ? '还没有最近编辑的剧集' : '还没有作品'"
            :description="dramaCount ? undefined : '点击上方「新建有声剧」，再导入整本原稿或添加单集。'"
          >
            <base-button v-if="dramaCount" variant="ghost" @click="router.push({ name: 'dramas' })"
              >查看有声剧</base-button
            >
          </sound-empty>
        </section>

        <section class="page-workspace__section">
          <header class="page-workspace__section-head">
            <h2>工作室概况</h2>
          </header>
          <studio-overview :dramas="dramas" :drama-count="dramaCount" :activity="activity" :voice-count="voiceCount" />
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

const router = useRouter();
const studio = useStudioStore();
const { dramas, unavailableDramas, dramaCount, recentEpisodes, activity, voices } = storeToRefs(studio);
const voiceCount = computed(() => voices.value.filter((voice) => !voice.preview).length);
const playing = ref('');

/** 导航成功后再打开新建弹窗，返回列表时不重复触发。 */
const handleCreate = async (): Promise<void> => {
  const failure = await router.push({ name: 'dramas' });
  if (!failure && router.currentRoute.value.name === 'dramas') studio.openWork('new');
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
