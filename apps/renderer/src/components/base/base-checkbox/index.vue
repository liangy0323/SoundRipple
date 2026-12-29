<template>
  <label class="base-checkbox">
    <input v-model="value" type="checkbox" class="base-checkbox__control" v-bind="$attrs" />
    <base-icon v-if="value" class="base-checkbox__check" icon="Check" :size="13" :stroke-width="3" />
    <slot />
  </label>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });

const value = defineModel<boolean>({ required: true });
</script>

<style lang="scss" scoped>
.base-checkbox {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  position: relative;
  user-select: none;
  cursor: pointer;
  font-size: var(--font-size-md);
  &__control {
    appearance: none;
    width: 16px;
    height: 16px;
    flex: none;
    cursor: inherit;
    margin: 0;
    background: var(--bg-field);
    border: 1px solid var(--border-hover);
    border-radius: 4px;
    transition:
      background-color var(--duration-fast),
      border-color var(--duration-fast);
    &:checked {
      border-color: var(--color-primary);
      background: var(--color-primary);
    }
  }
  &__check {
    color: var(--on-primary);
    position: absolute;
    left: 1.5px;
  }
  &:hover &__control:enabled {
    border-color: var(--color-primary);
  }
  &:has(:disabled) {
    opacity: var(--disabled-opacity);
    cursor: not-allowed;
  }
}
</style>
