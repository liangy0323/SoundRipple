<template>
  <section class="page page-drama-hub" aria-label="有声剧">
    <header class="page__header page-drama-hub__header">
      <h1>
        有声剧<small>共 {{ dramaCount }} 部</small>
      </h1>
      <base-button variant="primary" icon="Plus" @click="openWork('new')">新建作品</base-button>
    </header>
    <div v-if="dramaCount" class="page-drama-hub__tools">
      <base-input v-model="keyword" icon="Search" clearable aria-label="搜索作品名称" placeholder="搜索作品名称" />
      <base-select v-model="order" :options="orders" aria-label="作品排序" />
    </div>

    <div class="page__body">
      <base-scrollbar v-if="rows.length || unavailableRows.length" aria-label="作品列表">
        <ul class="page-drama-hub__grid">
          <li v-for="item in unavailableRows" :key="item.id" class="drama-card">
            <button
              class="drama-card__main"
              type="button"
              :aria-label="'检查作品附件，' + item.dramaTitle"
              @click="handleInspect(item.id)"
            >
              <span class="drama-card__cover drama-card__warning"><base-icon icon="CircleAlert" :size="28" /></span>
              <span class="drama-card__copy">
                <strong :title="item.dramaTitle">{{ item.dramaTitle }}</strong>
                <span>{{ item.issues[0].label }}{{ reasons[item.issues[0].reason] }}</span>
                <small>查看恢复方法</small>
              </span>
            </button>
          </li>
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
        :title="dramaCount ? '没有找到匹配的作品' : '还没有有声剧'"
        :description="dramaCount ? undefined : '点击右上角「新建作品」，稍后也可以再添加原稿。'"
        :size="dramaCount ? 168 : 260"
      >
        <base-button v-if="dramaCount" variant="ghost" @click="keyword = ''">查看全部作品</base-button>
      </sound-empty>
    </div>

    <base-dialog v-model="showRecovery" title="检查作品附件" :busy="checking">
      <div v-if="recovery" class="page-drama-hub__recovery">
        <strong>「{{ recovery.dramaTitle }}」暂时无法打开，作品记录已保留。</strong>
        <span>请检查读取权限或核对备份。恢复后重新检查即可继续编辑。</span>
        <div v-for="issue in recovery.issues" :key="issue.label">
          {{ issue.label }}{{ reasons[issue.reason] }}
          <small v-if="issue.key">{{ assetPath(issue.key) }}</small>
          <small v-else>无法确认文件位置，请保留现有作品库，核对备份中的附件索引。</small>
        </div>
        <span v-if="recoveryError" role="alert" class="base-field-error">{{ recoveryError }}</span>
      </div>
      <template #footer>
        <base-button :disabled="checking" @click="showRecovery = false">稍后处理</base-button>
        <base-button variant="primary" icon="RefreshCw" :loading="checking" @click="handleRetry">重新检查</base-button>
      </template>
    </base-dialog>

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
import { useSettingsStore, useStudioStore } from '@/stores';
import type { Drama } from '@/types';

const router = useRouter();
const studio = useStudioStore();
const settings = useSettingsStore();
const { dramas, unavailableDramas, dramaCount } = storeToRefs(studio);
const { openWork, removeDrama, retryDrama } = studio;

const orders = [
  { value: 'recent', label: '最近编辑' },
  { value: 'name', label: '作品名称' },
  { value: 'episodes', label: '集数从多到少' },
];
const order = ref('recent');
const keyword = ref('');
const selected = shallowRef<Drama>();
const showDelete = ref(false);
const showRecovery = ref(false);
const checking = ref(false);
const recoveryId = ref('');
const recoveryError = ref('');
const reasons = { missing: '缺失', damaged: '校验失败', unreadable: '无法读取', invalid: '文件索引异常' };

const recovery = computed(() => unavailableDramas.value.find((item) => item.id === recoveryId.value));
const query = computed(() => keyword.value.trim().toLowerCase());
const matches = (item: { dramaTitle: string }): boolean => item.dramaTitle.toLowerCase().includes(query.value);
const unavailableRows = computed(() => unavailableDramas.value.filter(matches));

const rows = computed(() => {
  const items = dramas.value.filter(matches);
  if (order.value === 'name') return items.sort((a, b) => a.dramaTitle.localeCompare(b.dramaTitle, 'zh-CN'));
  if (order.value === 'episodes') return items.sort((a, b) => b.episodes.length - a.episodes.length);
  return items;
});

const assetPath = (key: string): string => {
  const directory = settings.snapshot.workspaceDirectory || '作品库';
  return [directory, 'assets', key].join(directory.includes('\\') ? '\\' : '/');
};

const handleInspect = (id: string): void => {
  recoveryId.value = id;
  recoveryError.value = '';
  showRecovery.value = true;
};

const handleRetry = async (): Promise<void> => {
  if (checking.value || !recovery.value) return;
  checking.value = true;
  recoveryError.value = '';
  try {
    if (await retryDrama(recoveryId.value)) showRecovery.value = false;
    else recoveryError.value = '以上附件仍未通过检查，请核对文件及读取权限。';
  } catch {
    recoveryError.value = '无法读取作品，请检查工作盘连接后重试。';
  } finally {
    checking.value = false;
  }
};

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
