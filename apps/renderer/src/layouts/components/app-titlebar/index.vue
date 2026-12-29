<template>
  <header class="app-titlebar">
    <div class="app-titlebar__navigation" role="group" aria-label="应用导航">
      <button
        class="app-titlebar__button"
        type="button"
        :title="sidebarLabel"
        :aria-label="sidebarLabel"
        :aria-expanded="!props.isCollapsed"
        aria-controls="app-sidebar"
        @click="handleToggleSidebar"
      >
        <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M9 3v18" />
          <path :d="props.isCollapsed ? 'm14 9 3 3-3 3' : 'm16 9-3 3 3 3'" />
        </svg>
      </button>
      <button class="app-titlebar__button" type="button" title="后退" aria-label="后退" disabled>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
      </button>
      <button class="app-titlebar__button" type="button" title="前进" aria-label="前进" disabled>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
      </button>
    </div>

    <div class="app-titlebar__drag" aria-hidden="true" @dblclick="handleWindowAction('maximize')" />

    <div class="app-titlebar__controls" role="group" aria-label="窗口控制">
      <span v-if="errorMessage" role="alert">{{ errorMessage }}</span>
      <theme-toggle class="app-titlebar__button" />
      <button
        class="app-titlebar__button"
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
        class="app-titlebar__button"
        type="button"
        title="最小化"
        aria-label="最小化"
        :disabled="!windowApi"
        @click="handleWindowAction('minimize')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
      </button>
      <button
        class="app-titlebar__button"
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
        class="app-titlebar__button app-titlebar__button--close"
        type="button"
        title="关闭"
        aria-label="关闭"
        :disabled="!windowApi"
        @click="handleWindowAction('close')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19" /></svg>
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
import ThemeToggle from './theme-toggle.vue';
import type { WindowState } from '@soundripple/shared';
import type { WindowAction } from '@/types';

/**
 * 标题栏与侧栏共享布局组件维护的折叠状态。
 */
interface Props {
  /**
   * 决定侧栏按钮的图标、提示和可访问状态。
   */
  isCollapsed: boolean;
}

const props = defineProps<Props>();

/**
 * 布局操作交由父组件处理，原生窗口操作经桌面桥接执行。
 */
interface Emits {
  /**
   * 请求展开或收起侧栏。
   */
  'toggle-collapse': [];
}

const emits = defineEmits<Emits>();

const windowApi = typeof window !== 'undefined' ? window.electronAPI?.window : undefined;
const windowState = shallowRef<WindowState>({ isAlwaysOnTop: false, isMaximized: false });
const errorMessage = ref('');
let unsubscribeWindowState: (() => void) | undefined;
let shouldApplySnapshot = true;

const sidebarLabel = computed(() => (props.isCollapsed ? '展开侧栏' : '收起侧栏'));
const pinLabel = computed(() => (windowState.value.isAlwaysOnTop ? '取消置顶' : '置顶'));
const maximizeLabel = computed(() => (windowState.value.isMaximized ? '还原' : '最大化'));

const handleToggleSidebar = (): void => emits('toggle-collapse');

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
