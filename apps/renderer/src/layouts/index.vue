<template>
  <div class="app-shell">
    <app-titlebar :is-collapsed="isCollapsed" @toggle-collapse="handleToggleSidebar" />
    <div class="app-shell__body">
      <app-sidebar
        v-model:current="current"
        :is-collapsed="isCollapsed"
        :recent-episodes="props.recentEpisodes"
        @open-settings="emits('open-settings')"
      >
        <template v-if="$slots.sidebar" #default>
          <slot name="sidebar" :is-collapsed="isCollapsed" />
        </template>
      </app-sidebar>
      <main class="app-shell__workspace" aria-label="主工作区"><slot /></main>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppSidebar from './components/app-sidebar/index.vue';
import AppTitlebar from './components/app-titlebar/index.vue';
import type { RecentEpisode } from '@/types';

const current = defineModel<string>('current', { default: 'home' });

/**
 * 工作台与开发验收页共用桌面布局。
 */
interface Props {
  /**
   * 各单集按最后编辑时间倒序提供。
   */
  recentEpisodes?: readonly RecentEpisode[];
}

const props = defineProps<Props>();

/**
 * 全局设置由应用外层管理。
 */
interface Emits {
  /**
   * 打开桌面偏好设置。
   */
  'open-settings': [];
}

const emits = defineEmits<Emits>();

const isCollapsed = ref(false);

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
