<template>
  <aside
    id="app-sidebar"
    class="app-sidebar"
    :class="{ 'app-sidebar--collapsed': props.isCollapsed }"
    aria-label="侧栏"
  >
    <div class="app-sidebar__head">
      <div class="app-sidebar__brand">
        <img
          class="app-sidebar__logo"
          :src="soundRippleLogo"
          :alt="props.isCollapsed ? 'SoundRipple' : ''"
          draggable="false"
        />
        <span v-if="!props.isCollapsed" class="app-sidebar__brand-name">SoundRipple</span>
      </div>
    </div>
    <slot />
  </aside>
</template>

<script setup lang="ts">
import soundRippleLogo from '@/assets/images/soundripple.svg';

/**
 * 侧栏宽度由外层布局统一控制。
 */
interface Props {
  /**
   * 收起时保留窄侧栏，工作区自动占用释放的宽度。
   */
  isCollapsed: boolean;
}

const props = defineProps<Props>();
</script>

<style lang="scss" scoped>
.app-sidebar {
  --logo-size: 28px;

  display: flex;
  flex-direction: column;
  flex: none;
  width: var(--layout-sidebar-width);
  overflow: hidden;
  background-color: var(--bg-shell);

  &--collapsed {
    width: var(--layout-sidebar-collapsed-width);
  }

  @media (prefers-reduced-motion: no-preference) {
    transition: width var(--duration-layout) var(--ease-out);
  }

  &__head {
    display: flex;
    flex: none;
    align-items: center;
    height: 64px;
    /*
     * 将图标固定在窄侧栏的中线上，收起动画期间避免图标横跳。
     */
    padding-left: calc((var(--layout-sidebar-collapsed-width) - var(--logo-size)) / 2);
    user-select: none;
  }

  &__brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  &__logo {
    width: var(--logo-size);
    height: var(--logo-size);
  }

  &__brand-name {
    color: var(--text-primary);
    font-size: var(--font-size-display);
    font-weight: 650;
    letter-spacing: -0.025em;
  }
}
</style>
