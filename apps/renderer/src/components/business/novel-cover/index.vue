<template>
  <span class="novel-cover" :class="preset && 'novel-cover--' + preset" aria-hidden="true">
    <img :src="preset ? COVER_PRESETS[preset].src : customUrl" alt="" draggable="false" />
    <svg v-if="preset" viewBox="0 0 100 100" fill="currentColor">
      <text v-for="(line, index) in lines" :key="index" x="7" :y="8 + size * (index + 0.9)" :font-size="size">
        {{ line }}
      </text>
      <path v-if="props.cover === 'door' && lines.length <= 2" d="M8 57h18l3-3 3 3-3 2H8Z" opacity=".55" />
    </svg>
  </span>
</template>

<script setup lang="ts">
import { useObjectUrl } from '@/composables';
import { COVER_PRESETS } from '@/constants';
import type { DramaCover } from '@/types';

/**
 * 侧栏、作品卡片与封面选择器按相同比例排版。
 */
interface Props {
  /**
   * 预设标识或已裁剪的本地图片。
   */
  cover: DramaCover;
  /**
   * 完整作品名由外层展示，封面只保留可读的短标题。
   */
  title: string;
}

const props = defineProps<Props>();

const preset = computed(() => (typeof props.cover === 'string' ? props.cover : undefined));
const customUrl = useObjectUrl(() => (typeof props.cover === 'string' ? undefined : props.cover));

const characters = computed(() => Array.from(props.title.trim() || '作品名称'));

const columns = computed(() => {
  if (props.cover === 'tide' && characters.value.length <= 4) return 1;
  if (props.cover === 'letter' && characters.value.length <= 4) return 4;
  return characters.value.length <= 6 ? 2 : 3;
});

const size = computed(() => (columns.value === 2 ? 20 : columns.value === 1 ? 17 : 14));

const lines = computed(() => {
  const letters = characters.value.slice(0, columns.value * (columns.value === 1 ? 4 : 3));
  if (letters.length < characters.value.length) letters[letters.length - 1] = '…';
  const result = [];
  for (let start = 0; start < letters.length; start += columns.value) {
    result.push(letters.slice(start, start + columns.value).join(''));
  }
  return result;
});
</script>

<style lang="scss" scoped>
.novel-cover {
  display: block;
  position: relative;
  flex: none;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: var(--radius-md);
  color: var(--cover-gold);
  &--door {
    color: var(--cover-ink);
  }
  img,
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  svg {
    position: absolute;
    inset: 0;
    font-family: 'STSong', 'SimSun', 'Songti SC', serif;
    font-weight: 700;
    stroke: currentColor;
    stroke-width: 0.32;
  }
}
</style>
