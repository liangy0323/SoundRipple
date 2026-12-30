<template>
  <base-dialog :model-value="true" title="迁移工作目录" busy>
    <div class="storage-progress" role="status">
      <strong>{{ labels[progress.stage] }}</strong>
      <progress :value="progress.total ? progress.bytes : undefined" :max="progress.total || 1" />
      <div v-if="progress.total" class="u-tabular">
        {{ formatStorageSize(progress.bytes) }} / {{ formatStorageSize(progress.total) }}
      </div>
      <span>请保持磁盘连接。新目录校验成功后，后台任务将自动恢复。</span>
    </div>
  </base-dialog>
</template>

<script setup lang="ts">
import type { StorageProgress } from '@soundripple/shared';
import { formatStorageSize } from '@/utils';

interface Props {
  progress: StorageProgress;
}
defineProps<Props>();

const labels = {
  prepare: '正在保存任务进度并检查可用空间',
  copy: '正在复制作品库和媒体文件',
  verify: '正在核对文件内容',
  open: '正在加载新作品库',
  cleanup: '正在复核旧副本',
};
</script>

<style lang="scss" scoped>
.storage-progress {
  display: grid;
  gap: 14px;
  color: var(--text-secondary);

  strong {
    color: var(--text-primary);
  }
  progress {
    width: 100%;
    accent-color: var(--color-primary);
    height: 10px;
  }
}
</style>
