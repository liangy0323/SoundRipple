<template>
  <section class="page page-drama-hub" aria-label="有声剧">
    <header class="page__header page-drama-hub__header">
      <h1>
        有声剧<small>共 {{ dramas.length }} 部</small>
      </h1>
      <base-button variant="primary" icon="Plus" @click="openWork('new')">新建作品</base-button>
    </header>
    <div v-if="dramas.length" class="page-drama-hub__tools">
      <base-input v-model="keyword" icon="Search" clearable aria-label="搜索作品名称" placeholder="搜索作品名称" />
      <base-select v-model="order" :options="orders" aria-label="作品排序" />
    </div>

    <div class="page__body">
      <base-scrollbar v-if="rows.length" aria-label="作品列表">
        <ul class="page-drama-hub__grid">
          <li v-for="item in rows" :key="item.id" class="drama-card">
            <button
              class="drama-card__main"
              type="button"
              :aria-label="'查看作品，' + item.dramaTitle"
              @click="router.push({ name: 'drama-detail', params: { dramaId: item.id } })"
            >
              <novel-cover class="drama-card__cover" :cover="item.cover" :title="item.dramaTitle" />
              <span class="drama-card__copy">
                <strong :title="item.dramaTitle">{{ item.dramaTitle }}</strong>
                <span>{{ progress(item) }}</span>
                <small>{{ item.edited }}</small>
              </span>
            </button>
            <base-popover menu>
              <template #trigger="{ target }">
                <base-button
                  class="drama-card__more"
                  :popovertarget="target"
                  variant="icon"
                  size="sm"
                  icon="Ellipsis"
                  :aria-label="'更多操作，' + item.dramaTitle"
                />
              </template>
              <template #default="{ close }">
                <div class="drama-card__menu">
                  <base-button variant="ghost" size="sm" icon="TextPen" @click="handleEdit(item, close)"
                    >编辑名称与封面</base-button
                  >
                  <base-button
                    class="drama-card__delete"
                    variant="ghost"
                    size="sm"
                    icon="Trash2"
                    @click="handleConfirmDelete(item, close)"
                    >删除作品</base-button
                  >
                </div>
              </template>
            </base-popover>
          </li>
        </ul>
      </base-scrollbar>
      <sound-empty
        v-else
        class="page__empty"
        :title="dramas.length ? '没有找到匹配的作品' : '还没有有声剧'"
        :description="dramas.length ? undefined : '点击右上角「新建作品」，稍后也可以再添加原稿。'"
        :size="dramas.length ? 168 : 260"
      >
        <base-button v-if="dramas.length" variant="ghost" @click="keyword = ''">查看全部作品</base-button>
      </sound-empty>
    </div>

    <base-dialog v-model="showDelete" title="删除作品">
      <div class="page-drama-hub__confirm">
        确定删除「{{ selected?.dramaTitle }}」吗？{{
          selected && studio.isLocal(selected.id)
            ? '作品及原稿将归档并从列表移除，原始文件不受影响。'
            : '此示例将在本次会话中移除，本地文件不受影响。'
        }}
      </div>
      <template #footer>
        <base-button @click="showDelete = false">取消</base-button>
        <base-button variant="danger" @click="handleDelete">删除</base-button>
      </template>
    </base-dialog>
  </section>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import { useStudioStore } from '@/stores';
import type { Drama } from '@/types';

const router = useRouter();
const studio = useStudioStore();
const { dramas } = storeToRefs(studio);
const { openWork, removeDrama } = studio;

const orders = [
  { value: 'recent', label: '最近编辑' },
  { value: 'name', label: '作品名称' },
  { value: 'episodes', label: '集数从多到少' },
];
const order = ref('recent');
const keyword = ref('');
const selected = shallowRef<Drama>();
const showDelete = ref(false);

const rows = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  const items = dramas.value.filter((item) => item.dramaTitle.toLowerCase().includes(query));
  if (order.value === 'name') return items.sort((a, b) => a.dramaTitle.localeCompare(b.dramaTitle, 'zh-CN'));
  if (order.value === 'episodes') return items.sort((a, b) => b.episodes.length - a.episodes.length);
  return items;
});

const progress = (item: Drama): string => {
  if (item.manuscript && !item.manuscript.confirmed) return '待确认章节';
  if (!item.episodes.length) return '共 0 集';
  const completed = item.episodes.filter((episode) => studio.stageFor(item.id, episode.id) === 'done').length;
  return '共 ' + item.episodes.length + ' 集 · 已完成 ' + completed + ' 集';
};

const handleEdit = (item: Drama, close: () => void): void => {
  close();
  openWork('new', item);
};

const handleConfirmDelete = (item: Drama, close: () => void): void => {
  close();
  selected.value = item;
  showDelete.value = true;
};

const handleDelete = async (): Promise<void> => {
  if (!showDelete.value || !selected.value) return;
  if (!(await removeDrama(selected.value.id))) return;
  showDelete.value = false;
  selected.value = undefined;
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
