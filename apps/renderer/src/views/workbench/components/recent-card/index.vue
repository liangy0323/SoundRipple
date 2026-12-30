<template>
  <article class="recent-card">
    <button
      class="recent-card__main"
      type="button"
      :title="props.episode.dramaTitle + ' · ' + props.episode.episodeTitle"
      @click="emits('open')"
    >
      <novel-cover class="recent-card__cover" :cover="props.episode.cover" :title="props.episode.dramaTitle" />
      <span class="recent-card__caption">
        <strong>{{ props.episode.dramaTitle }}</strong>
        <span>{{ props.episode.episodeTitle }}</span>
        <small>{{ props.episode.edited }}</small>
      </span>
    </button>

    <div class="recent-card__footer">
      <episode-player
        v-if="master || sampleSeconds"
        :key="master?.id"
        v-model:playing="playing"
        :episode-id="props.episode.id"
        :title="props.episode.dramaTitle"
        :master="master"
        :sample-seconds="sampleSeconds"
        compact
        @unavailable="studio.checkMaster(props.episode.dramaId, props.episode.id, $event)"
      />
      <span v-else class="recent-card__empty">尚未生成音频</span>
      <button type="button" class="recent-card__resume" @click="emits('open')">
        {{ master ? '回听成品' : props.episode.duration || props.episode.script ? '继续制作' : '添加原稿'
        }}<base-icon icon="ArrowRight" :size="15" />
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import EpisodePlayer from '@/components/business/episode-player/index.vue';
import { useStudioStore } from '@/stores';
import NovelCover from '@/components/business/novel-cover/index.vue';
import type { RecentEpisode } from '@/types';

const playing = defineModel<string>('playing', { required: true });

/**
 * 作品摘要和继续制作始终指向同一集。
 */
interface Props {
  /**
   * 当前回听与编辑的单集。
   */
  episode: RecentEpisode;
}

const props = defineProps<Props>();

/**
 * 单集跳转由工作台统一处理。
 */
interface Emits {
  /**
   * 打开当前单集。
   */
  open: [];
}

const emits = defineEmits<Emits>();

const studio = useStudioStore();
const master = computed(() => studio.masterFor(props.episode.dramaId, props.episode.id));
const sampleSeconds = computed(() => (studio.isDesktop ? undefined : props.episode.duration));
</script>

<style lang="scss" src="./index.scss" scoped></style>
