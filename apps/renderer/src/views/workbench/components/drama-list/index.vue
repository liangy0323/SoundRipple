<template>
  <section class="drama-list" aria-label="作品列表">
    <div v-if="props.dramas.length" class="drama-list__tools">
      <base-input v-model="keyword" icon="Search" clearable aria-label="搜索作品名称" placeholder="搜索作品名称" />
      <base-select v-model="order" :options="orders" aria-label="作品排序" />
    </div>

    <ul v-if="rows.length" class="drama-list__grid">
      <li v-for="item in rows" :key="item.id" class="drama-card">
        <button
          class="drama-card__main"
          type="button"
          :aria-label="'查看作品，' + item.dramaTitle"
          @click="handleDetail(item)"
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
    <div v-else class="drama-list__empty">
      <base-icon :icon="props.dramas.length ? 'Search' : 'Headphones'" :size="30" />
      <strong>{{ props.dramas.length ? '没有找到匹配的作品' : '还没有有声剧' }}</strong>
      <base-button v-if="props.dramas.length" variant="ghost" @click="keyword = ''">查看全部作品</base-button>
      <span v-else>点击「新建作品」，稍后也可以再添加原稿。</span>
    </div>

    <base-dialog v-model="showDelete" title="删除作品">
      <div class="drama-list__confirm">
        确定删除「{{ selected?.dramaTitle }}」吗？本次会话中的作品和原稿将被移除，本地文件不受影响。
      </div>
      <template #footer>
        <base-button @click="showDelete = false">取消</base-button>
        <base-button variant="danger" @click="handleDelete">删除</base-button>
      </template>
    </base-dialog>

    <base-dialog v-model="showDetail" title="作品概览">
      <div v-if="selected" class="drama-list__summary">
        <novel-cover class="drama-card__cover" :cover="selected.cover" :title="selected.dramaTitle" />
        <div>
          <strong>{{ selected.dramaTitle }}</strong>
          <div>{{ progress(selected) }}</div>
          <small>{{ selected.latest ? '最近编辑 · ' + selected.latest.episodeTitle : '还没有原稿' }}</small>
        </div>
      </div>
      <template #footer>
        <base-button @click="showDetail = false">返回列表</base-button>
        <base-button variant="primary" @click="handleOpen">{{
          selected?.latest ? '打开最近编辑' : '添加首集'
        }}</base-button>
      </template>
    </base-dialog>
  </section>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import type { Drama } from '@/types';

/**
 * 列表以作品为单位，最近编辑顺序由工作台提供。
 */
interface Props {
  /**
   * 包含尚未添加原稿的空作品。
   */
  dramas: readonly Drama[];
}

const props = defineProps<Props>();

/**
 * 复用现有的会话内编辑入口。
 */
interface Emits {
  /**
   * 修改名称和封面。
   */
  edit: [item: Drama];
  /**
   * 确认后按作品标识移除，保留其他同名作品。
   */
  remove: [id: string];
  /**
   * 打开原稿或添加首集。
   */
  open: [item: Drama];
}

const emits = defineEmits<Emits>();

const orders = [
  { value: 'recent', label: '最近编辑' },
  { value: 'name', label: '作品名称' },
  { value: 'episodes', label: '集数从多到少' },
];
const order = ref('recent');
const keyword = ref('');
const selected = shallowRef<Drama>();
const showDetail = ref(false);
const showDelete = ref(false);

const rows = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  const items = props.dramas.filter((item) => item.dramaTitle.toLowerCase().includes(query));
  if (order.value === 'name') return items.sort((a, b) => a.dramaTitle.localeCompare(b.dramaTitle, 'zh-CN'));
  if (order.value === 'episodes') return items.sort((a, b) => b.episodeCount - a.episodeCount);
  return items;
});

const progress = (item: Drama): string => {
  if (!item.episodeCount) return item.latest ? '原稿待分集' : '共 0 集';
  return '共 ' + item.episodeCount + ' 集 · 已完成 ' + item.completedCount + ' 集';
};

const handleDetail = (item: Drama): void => {
  selected.value = item;
  showDetail.value = true;
};

const handleEdit = (item: Drama, close: () => void): void => {
  close();
  emits('edit', item);
};

const handleConfirmDelete = (item: Drama, close: () => void): void => {
  close();
  selected.value = item;
  showDelete.value = true;
};

const handleDelete = (): void => {
  if (!showDelete.value || !selected.value) return;
  showDelete.value = false;
  emits('remove', selected.value.id);
};

const handleOpen = (): void => {
  showDetail.value = false;
  if (selected.value) emits('open', selected.value);
};

watch(
  () => props.dramas,
  (items, previous) => {
    if (items.length > previous.length) {
      keyword.value = '';
      order.value = 'recent';
    }
  }
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
