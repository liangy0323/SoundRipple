<template>
  <header class="app-titlebar">
    <div class="app-titlebar__navigation" role="group" aria-label="应用导航">
      <slot name="navigation">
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
        <button
          class="app-titlebar__button"
          type="button"
          title="后退"
          aria-label="后退"
          :disabled="!canNavigateBack"
          @click="router.back()"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
        </button>
        <button
          class="app-titlebar__button"
          type="button"
          title="前进"
          aria-label="前进"
          :disabled="!canNavigateForward"
          @click="router.forward()"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </button>
      </slot>
    </div>

    <window-controls />
  </header>
</template>

<script setup lang="ts">
import WindowControls from '@/components/business/window-controls/index.vue';
import { canNavigateBack, canNavigateForward } from '@/router';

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

const router = useRouter();
const sidebarLabel = computed(() => (props.isCollapsed ? '展开侧栏' : '收起侧栏'));

const handleToggleSidebar = (): void => emits('toggle-collapse');
</script>

<style lang="scss" src="./index.scss" scoped></style>
