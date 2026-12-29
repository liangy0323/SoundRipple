<template>
  <div class="window-controls">
    <div class="window-controls__drag" aria-hidden="true" @dblclick="handleWindowAction('maximize')" />

    <div class="window-controls__controls" role="group" aria-label="窗口控制">
      <span v-if="errorMessage" role="alert">{{ errorMessage }}</span>
      <theme-toggle class="window-controls__button" />
      <button
        class="window-controls__button"
        type="button"
        :title="pinLabel"
        :aria-label="pinLabel"
        :aria-pressed="windowState.isAlwaysOnTop"
        :disabled="!windowApi"
        @click="handleWindowAction('toggleAlwaysOnTop')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 17v5M5 17h14v-1c0-2-3-3-3-5V5l2-3H6l2 3v6c0 2-3 3-3 5Z" />
          <path v-if="windowState.isAlwaysOnTop" d="M2 2l20 20" />
        </svg>
      </button>
      <button
        class="window-controls__button"
        type="button"
        title="最小化"
        aria-label="最小化"
        :disabled="!windowApi"
        @click="handleWindowAction('minimize')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
      </button>
      <button
        class="window-controls__button"
        type="button"
        :title="maximizeLabel"
        :aria-label="maximizeLabel"
        :disabled="!windowApi"
        @click="handleWindowAction('maximize')"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
          <g v-if="windowState.isMaximized">
            <path d="M8 7V4a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-3" />
            <rect x="3" y="7" width="14" height="14" rx="1.5" />
          </g>
          <rect v-else x="3" y="3" width="18" height="18" rx="2" />
        </svg>
      </button>
      <button
        class="window-controls__button window-controls__button--close"
        type="button"
        title="关闭"
        aria-label="关闭"
        :disabled="!windowApi"
        @click="handleWindowAction('close')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19" /></svg>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import ThemeToggle from './theme-toggle.vue';
import type { WindowState } from '@soundripple/shared';
import type { WindowAction } from '@/types';

const windowApi = typeof window !== 'undefined' ? window.electronAPI?.window : undefined;
const windowState = shallowRef<WindowState>({ isAlwaysOnTop: false, isMaximized: false });
const errorMessage = ref('');
let unsubscribeWindowState: (() => void) | undefined;
let shouldApplySnapshot = true;

const pinLabel = computed(() => (windowState.value.isAlwaysOnTop ? '取消置顶' : '置顶'));
const maximizeLabel = computed(() => (windowState.value.isMaximized ? '还原' : '最大化'));

const handleWindowAction = async (action: WindowAction): Promise<void> => {
  errorMessage.value = '';
  try {
    await windowApi?.[action]();
  } catch (error) {
    errorMessage.value = '窗口操作失败，请重试';
    console.error(errorMessage.value, error);
  }
};

onMounted(async () => {
  if (!windowApi) return;
  // 先订阅再查询。查询期间收到的原生状态比初始快照更新，卸载后也不再接收快照。
  unsubscribeWindowState = windowApi.onStateChanged((nextState) => {
    if (!nextState) return;
    shouldApplySnapshot = false;
    windowState.value = nextState;
  });
  try {
    const snapshot = await windowApi.getState();
    if (shouldApplySnapshot) windowState.value = snapshot ?? windowState.value;
  } catch (error) {
    console.error('读取窗口状态失败。', error);
  }
});

onBeforeUnmount(() => {
  shouldApplySnapshot = false;
  unsubscribeWindowState?.();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
