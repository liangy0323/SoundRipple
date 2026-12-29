<template>
  <div class="app-shell">
    <app-titlebar :is-collapsed="isCollapsed" @toggle-collapse="handleToggleSidebar" />
    <div class="app-shell__body">
      <app-sidebar :is-collapsed="isCollapsed">
        <slot name="sidebar" :is-collapsed="isCollapsed" />
      </app-sidebar>
      <main class="app-shell__workspace" aria-label="主工作区"><slot /></main>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppSidebar from './components/app-sidebar/index.vue';
import AppTitlebar from './components/app-titlebar/index.vue';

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
