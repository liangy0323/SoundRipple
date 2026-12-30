<template>
  <div
    class="creation-entries"
    :class="{
      'creation-entries--workbench': !props.inDrama,
      'creation-entries--illustrated': props.illustrated && !props.inDrama,
    }"
  >
    <button
      v-for="entry in entries"
      :key="entry.id"
      class="creation-entries__item"
      :class="'creation-entries__item--' + entry.id"
      type="button"
      @click="handleEntry(entry)"
    >
      <shortcut-art v-if="props.illustrated && entry.id !== 'book' && entry.id !== 'single'" :kind="entry.id" />
      <img v-else :src="entry.art" alt="" draggable="false" />
      <span class="creation-entries__item-copy">
        <strong>{{ entry.name }}</strong>
        <span>{{ entry.action }}<base-icon icon="ArrowUpRight" :size="15" /></span>
      </span>
    </button>
  </div>
  <base-toast v-if="!props.inDrama" v-model="notice" />
</template>

<script setup lang="ts">
import ShortcutArt from './shortcut-art/index.vue';
import book from '@/assets/images/workbench/book.png';
import episode from '@/assets/images/workbench/episode.svg';
import drama from '@/assets/images/workbench/drama.webp';
import clone from '@/assets/images/workbench/voice-clone.webp';
import audition from '@/assets/images/workbench/audition.webp';
import type { CreationMode } from '@/types';

/**
 * 作品内仅提供原稿入口，归属已由当前工作区确定。
 */
interface Props {
  /**
   * 在作品内显示原稿操作，工作台显示创作快捷入口。
   */
  inDrama?: boolean;
  /**
   * 工作台使用等轴测插画，省略时沿用静态场景图。
   */
  illustrated?: boolean;
}

const props = defineProps<Props>();

/**
 * 只有作品内的卡片会发起导入。
 */
interface Emits {
  /**
   * 为当前作品导入原稿或添加单集。
   */
  choose: [entry: Exclude<CreationMode, 'new'>];
}

const emits = defineEmits<Emits>();

const router = useRouter();
const notice = ref('');
const dramaEntries = [
  { id: 'book', name: '整本导入', action: '导入原稿', art: book },
  { id: 'single', name: '添加单集', action: '粘贴或导入', art: episode },
] as const;
const shortcuts = [
  {
    id: 'new',
    name: '新建有声剧',
    action: '新建作品',
    art: drama,
    hint: '功能待上线。届时将跳转到「有声剧」并打开「新建作品」弹窗。',
  },
  {
    id: 'clone',
    name: '克隆音色',
    action: '开始克隆',
    art: clone,
  },
  {
    id: 'audition',
    name: '试音间',
    action: '开始试音',
    art: audition,
    hint: '试音间暂未开放，敬请期待。',
  },
] as const;
const entries = computed(() => (props.inDrama ? dramaEntries : shortcuts));

const handleEntry = (entry: (typeof entries.value)[number]): void => {
  if (entry.id === 'clone') void router.push({ name: 'voice-clone' });
  else if ('hint' in entry) notice.value = entry.hint;
  else emits('choose', entry.id);
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
