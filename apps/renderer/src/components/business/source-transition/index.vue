<template>
  <base-dialog v-model="waiting" title="正在提取正文" busy>
    <div class="source-transition" role="status">
      <base-icon icon="LoaderCircle" :size="22" />
      <div>
        <strong>{{ title }}</strong>
        <p>{{ model }} 正在核对本集原稿，提取完成后请确认要排除的内容。</p>
      </div>
    </div>
    <template #footer><base-button @click="skip?.()">先看原稿</base-button></template>
  </base-dialog>
</template>

<script setup lang="ts">
import { useSourceExtractionStore, useStudioStore, useSettingsStore } from '@/stores';
const router = useRouter();
const extraction = useSourceExtractionStore();
const studio = useStudioStore();
const settings = useSettingsStore();
const waiting = ref(false);
const title = ref('');
const model = ref('');
let skip: (() => void) | undefined;

/** 等待本集建议后再切换页面。提前查看不会取消已发出的请求。 */
const unregister = router.beforeResolve(async (to) => {
  if (to.name !== 'episode' || !studio.isDesktop) return;
  const id = String(to.params.dramaId);
  const episodeId = String(to.params.episodeId);
  if (window.electronAPI?.settings && settings.loadStatus !== 'ready') await settings.ensureLoaded();
  const request = extraction.prepare(id, episodeId);
  if (!request) return;
  let release!: () => void;
  const early = new Promise<void>((resolve) => {
    release = resolve;
  });
  skip = release;
  title.value =
    studio.dramas.find((item) => item.id === id)?.episodes.find((item) => item.id === episodeId)?.episodeTitle ?? '';
  model.value = settings.activeModel?.model ?? 'AI';
  waiting.value = true;
  try {
    await Promise.race([request, early]);
  } finally {
    if (skip === release) {
      waiting.value = false;
      skip = undefined;
    }
  }
});
onBeforeUnmount(() => {
  skip?.();
  unregister();
});
</script>

<style lang="scss" scoped>
.source-transition {
  display: flex;
  align-items: center;
  gap: 14px;
  overflow-wrap: anywhere;
  svg {
    flex: none;
    color: var(--color-primary);
    animation: turn 1s linear infinite;
  }
  p {
    color: var(--text-secondary);
    margin: 6px 0 0;
    line-height: 1.7;
  }
}
@keyframes turn {
  to {
    transform: rotate(360deg);
  }
}
</style>
