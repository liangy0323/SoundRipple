<template>
  <textarea v-model="value" class="base-field base-textarea" :rows="props.rows" />
</template>

<script setup lang="ts">
const value = defineModel<string>({ required: true });

/**
 * 多行纯文本编辑框，使用原生输入限制、选区与撤销行为。
 */
interface Props {
  /**
   * 首次显示的可见行数。
   */
  rows?: number;
}

const props = withDefaults(defineProps<Props>(), {
  rows: 3,
});
</script>

<style lang="scss" scoped>
.base-textarea {
  display: block;
  resize: vertical;
  padding-block: 8px;
  &::placeholder {
    color: var(--text-muted);
  }
}
</style>
