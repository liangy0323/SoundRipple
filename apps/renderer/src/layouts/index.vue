<template>
  <div class="app-shell">
    <app-titlebar :is-collapsed="isCollapsed" @toggle-collapse="handleToggleSidebar" />
    <div class="app-shell__body">
      <app-sidebar :is-collapsed="isCollapsed" :recent-episodes="recentEpisodes" @open-settings="isSettingsOpen = true">
        <template v-if="$slots.sidebar" #default>
          <slot name="sidebar" :is-collapsed="isCollapsed" />
        </template>
      </app-sidebar>
      <main class="app-shell__workspace" aria-label="主工作区">
        <slot>
          <router-view :key="pageKey" />
        </slot>
      </main>
    </div>
    <task-center v-if="!$slots.sidebar && !isSettingsOpen" />
    <appearance-settings v-if="!$slots.sidebar" v-model="isSettingsOpen" />
  </div>
</template>

<script setup lang="ts">
import TaskCenter from '@/components/business/task-center/index.vue';
import AppSidebar from './components/app-sidebar/index.vue';
import AppTitlebar from './components/app-titlebar/index.vue';
import AppearanceSettings from './components/appearance-settings/index.vue';
import { useStudioStore } from '@/stores';

const route = useRoute();
const { recentEpisodes } = storeToRefs(useStudioStore());
const isSettingsOpen = ref(false);
const isCollapsed = ref(false);

// 子路由切换时保留工坊，独立页面按路径重建，避免串用上一部作品的状态。
const pageKey = computed(() => {
  const page = route.matched[1];
  return page?.children.length ? page.name : route.path;
});

const handleToggleSidebar = (): void => {
  isCollapsed.value = !isCollapsed.value;
};
</script>

<style lang="scss" scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background-color: var(--bg-shell);

  &__body {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  &__workspace {
    position: relative;
    isolation: isolate;
    container-type: inline-size;
    width: 100%;
    height: 100%;
    --gutter: clamp(22px, 3.5cqw, 48px);
    --gap: clamp(12px, 1.58cqw, 22px);
    flex: 1;
    min-width: 0;
    overflow: hidden;
    background-color: var(--bg-workspace);
    border-top: var(--border-workspace);
    border-left: var(--border-workspace);
    border-top-left-radius: var(--radius-md);
  }
}
</style>
