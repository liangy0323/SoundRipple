<template>
  <div class="base-scrollbar">
    <slot />
  </div>
</template>

<style lang="scss" scoped>
.base-scrollbar {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
</style>
