<template>
  <button type="button" role="switch" class="base-switch" :aria-checked="value" @click="value = !value"></button>
</template>

<script setup lang="ts">
const value = defineModel<boolean>({ required: true });
</script>

<style lang="scss" scoped>
.base-switch {
  width: 34px;
  height: 20px;
  padding: 3px;
  border-radius: var(--radius-round);
  border: 0;
  background: var(--border-hover);
  transition: background-color var(--duration-fast);
  &::after {
    display: block;
    content: '';
    width: 14px;
    height: 14px;
    background: var(--switch-thumb);
    box-shadow: var(--shadow-control);
    border-radius: 50%;
    transition: transform var(--duration-enter) var(--ease-out);
  }
  &:enabled:hover {
    background: var(--text-muted);
  }
  &[aria-checked='true'] {
    background: var(--color-primary);
    &:enabled:hover {
      background: var(--color-primary-hover);
    }
    &::after {
      transform: translateX(14px);
    }
  }
  &:disabled {
    opacity: var(--disabled-opacity);
    cursor: not-allowed;
  }
}
</style>
