<template>
  <main class="episode-studio">
    <header class="episode-studio__titlebar">
      <base-button variant="ghost" size="sm" icon="ArrowLeft" @click="handleReturn">{{
        fromDrama ? '返回作品' : '返回工作台'
      }}</base-button>
      <template v-if="drama && episode">
        <span>{{ drama.dramaTitle }}</span
        ><base-icon icon="ChevronRight" :size="14" /><strong>{{ episode.episodeTitle }}</strong>
      </template>
      <task-center compact />
      <window-controls />
    </header>
    <studio-desk
      v-if="drama && episode"
      :key="route.path"
      :drama="drama"
      :episode="episode"
      @background="handleBackground"
    />
    <sound-empty v-else class="page__body" title="找不到该剧集">
      <base-button variant="ghost" @click="router.replace({ name: 'dramas' })">查看全部作品</base-button>
    </sound-empty>
  </main>
</template>

<script setup lang="ts">
import TaskCenter from '@/components/business/task-center/index.vue';
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import WindowControls from '@/components/business/window-controls/index.vue';
import StudioDesk from './components/studio-desk/index.vue';
import { useStudioStore } from '@/stores';

const route = useRoute();
const router = useRouter();
const studio = useStudioStore();
onBeforeRouteLeave(() => studio.flush());
onBeforeRouteUpdate(() => studio.flush());
const { dramas } = storeToRefs(studio);
const drama = computed(() => dramas.value.find((item) => item.id === route.params.dramaId));
const episode = computed(() => drama.value?.episodes.find((item) => item.id === route.params.episodeId));
const fromDrama = computed(() => route.query.from === 'drama');

const handleBackground = (): void => {
  void router.replace({ name: 'drama-detail', params: { dramaId: route.params.dramaId } });
};

const handleReturn = (): void => {
  if (fromDrama.value && drama.value) handleBackground();
  else void router.replace({ name: 'home' });
};
</script>

<style lang="scss" scoped>
.episode-studio {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-shell);
  padding: 0 10px 10px;
  overflow: hidden;
  &__titlebar {
    flex: none;
    display: flex;
    align-items: center;
    height: var(--layout-titlebar-height);
    gap: 8px;
    color: var(--text-secondary);
    font-size: var(--font-size-md);
    user-select: none;
    span,
    strong {
      max-width: 23vw;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    span {
      border-left: 1px solid var(--border-control);
      padding-left: 16px;
    }
    strong {
      color: var(--text-primary);
      font-weight: 550;
    }
  }
}
</style>
