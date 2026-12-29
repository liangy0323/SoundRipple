<template>
  <div class="creation-entries">
    <button
      v-for="entry in entries"
      :key="entry.id"
      class="creation-entries__item"
      :class="'creation-entries__item--' + entry.id"
      type="button"
      @click="emits('choose', entry.id)"
    >
      <img :src="entry.art" alt="" draggable="false" />
      <span class="creation-entries__item-copy">
        <strong>{{ entry.name }}</strong>
        <span>{{ entry.action }}<base-icon icon="ArrowUpRight" :size="15" /></span>
      </span>
    </button>
  </div>
</template>

<script setup lang="ts">
import type { CreationMode } from '@/types';
import book from '@/assets/images/workbench/book.png';
import episode from '@/assets/images/workbench/episode.svg';
import voice from '@/assets/images/workbench/voice.png';

/**
 * 作品内仅提供原稿入口，归属已由当前工作区确定。
 */
interface Props {
  /**
   * 隐藏音色库入口，并使用追加剧集的文案。
   */
  inDrama?: boolean;
}

const props = defineProps<Props>();

/**
 * 由所在页面决定是否关联现有作品。
 */
interface Emits {
  /**
   * 选中的快捷入口。
   */
  choose: [entry: Exclude<CreationMode, 'new'> | 'voices'];
}

const emits = defineEmits<Emits>();

const entries = computed(() => {
  const sources = [
    { id: 'book', name: '整本导入', action: '导入原稿', art: book },
    {
      id: 'single',
      name: props.inDrama ? '添加单集' : '单集制作',
      action: props.inDrama ? '粘贴或导入' : '开始制作',
      art: episode,
    },
  ] as const;
  return props.inDrama
    ? sources
    : [...sources, { id: 'voices', name: '我的音色', action: '浏览音色', art: voice } as const];
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
