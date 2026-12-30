<template>
  <div class="base-input">
    <div class="base-field">
      <base-icon v-if="props.icon" class="base-input__icon" :icon="props.icon" />
      <input
        ref="inputRef"
        v-model="value"
        class="base-input__control"
        v-bind="$attrs"
        :type="props.showPassword && revealed ? 'text' : props.type"
        :disabled="props.disabled"
        :readonly="props.readonly"
        :aria-invalid="props.invalid || !!props.error || undefined"
        :aria-errormessage="props.error ? errorId : undefined"
      />
      <base-button
        v-if="props.clearable && value && !props.readonly && !props.disabled"
        variant="icon"
        size="sm"
        icon="X"
        aria-label="清空输入"
        class="base-input__clear"
        @click="handleClear"
      />
      <base-button
        v-if="props.showPassword && props.type === 'password'"
        variant="icon"
        size="sm"
        :disabled="props.disabled"
        :icon="revealed ? 'EyeOff' : 'Eye'"
        :aria-label="revealed ? '隐藏密钥' : '显示密钥'"
        @click="revealed = !revealed"
      />
      <slot name="suffix" />
    </div>
    <span v-if="props.error" :id="errorId" class="base-field-error" role="alert">{{ props.error }}</span>
  </div>
</template>

<script setup lang="ts">
import type { icons } from '@/constants';

defineOptions({ inheritAttrs: false });

const value = defineModel<string>({ required: true });

/**
 * 单行文本输入。标签、占位文字、输入限制和事件直接传递给原生输入框。
 */
interface Props {
  /**
   * 原生输入类型。
   */
  type?: string;
  /**
   * 仅允许查看本次新输入的密码。
   */
  showPassword?: boolean;
  /**
   * 输入框左侧的装饰图标。
   */
  icon?: keyof typeof icons;
  /**
   * 有内容时允许一键清空。
   */
  clearable?: boolean;
  /**
   * 表单验证未通过时的说明。
   */
  error?: string;
  /**
   * 由外部提供错误提示时标记校验状态。
   */
  invalid?: boolean;
  /**
   * 禁止编辑和聚焦。
   */
  disabled?: boolean;
  /**
   * 允许选中和复制，不允许修改。
   */
  readonly?: boolean;
}

const props = defineProps<Props>();

const revealed = ref(false);
const errorId = useId();
const inputRef = useTemplateRef<HTMLInputElement>('inputRef');

const handleClear = (): void => {
  value.value = '';
  inputRef.value?.focus();
};
</script>

<style lang="scss" scoped>
.base-input {
  min-width: 0;
  &__control {
    width: 100%;
    min-width: 0;
    align-self: stretch;
    border: 0;
    padding: 0;
    outline: none;
    background: transparent;
    &::placeholder {
      color: var(--text-muted);
    }
    &::-webkit-search-cancel-button {
      display: none;
    }
  }
  &__icon {
    color: var(--text-muted);
  }
  &__clear {
    margin-right: -8px;
  }
}
</style>
