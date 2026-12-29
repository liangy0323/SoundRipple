<template>
  <section class="drama-hero" aria-label="作品资料" :style="{ '--cover-color': color }">
    <img v-if="src" class="drama-hero__scene" :src="src" alt="" draggable="false" />
    <novel-cover
      class="drama-hero__cover"
      :cover="props.drama.cover"
      :title="props.drama.dramaTitle"
      @load.capture="handleCoverLoad"
    />
    <div class="drama-hero__info">
      <div class="drama-hero__title">
        <h1 :title="props.drama.dramaTitle">{{ props.drama.dramaTitle }}</h1>
        <base-button
          icon="TextPen"
          variant="icon"
          size="sm"
          title="编辑资料"
          aria-label="编辑资料"
          @click="emits('edit')"
        />
      </div>
      <div class="drama-hero__meta">
        <span><base-icon icon="Headphones" :size="15" />{{ props.drama.episodes.length }} 集</span>
        <span><base-icon icon="UsersRound" :size="15" />{{ props.drama.characters.length }} 个角色</span>
        <span v-if="props.drama.edited" class="drama-hero__time">{{ props.drama.edited }}</span>
      </div>
      <div v-if="latest" class="drama-hero__resume">
        上次编辑
        <span :title="latest.episodeTitle">{{ latest.episodeTitle }}</span>
        <button type="button" @click="emits('open', latest.id)">
          继续编辑<base-icon icon="ArrowRight" :size="15" />
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import { getCoverColor } from './cover-color';
import type { Drama } from '@/types';

/**
 * 头图与最近编辑入口均取自当前作品。
 */
interface Props {
  /**
   * 工作区当前展示的作品。
   */
  drama: Drama;
}

const props = defineProps<Props>();

/**
 * 作品资料与单集导航交给工作区处理。
 */
interface Emits {
  /**
   * 编辑当前作品的名称和封面。
   */
  edit: [];
  /**
   * 继续打开上次编辑的单集。
   */
  open: [id: string];
}

const emits = defineEmits<Emits>();

const src = ref('');
const color = ref<string>();
const latest = computed(() => props.drama.episodes.find((episode) => episode.id === props.drama.latestId));

// 捕获封面内部图片的加载事件，沿用其临时地址，不重复创建 Blob URL。
const handleCoverLoad = (event: Event): void => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  src.value = image.currentSrc;
  color.value = getCoverColor(props.drama.cover, image);
};

watch(
  () => props.drama.cover,
  () => {
    src.value = '';
    color.value = undefined;
  }
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
