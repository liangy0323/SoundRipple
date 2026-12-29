<template>
  <button id="character-voice" type="button" class="voice-choice" aria-haspopup="dialog" @click="open = true">
    <template v-if="selected">
      <voice-avatar class="voice-choice__avatar" :src="selected.avatar" />
      <strong>{{ selected.name }}</strong>
      <span>{{ selected.source === 'system' ? '系统音色' : '克隆音色' }}</span>
      <span class="voice-choice__action">更换</span>
    </template>
    <template v-else>
      <base-icon icon="AudioLines" />
      <span>{{ voiceId ? '音色不可用，请重新选择' : '从「我的音色」中选择' }}</span>
    </template>
    <base-icon icon="ChevronRight" :size="16" />
  </button>

  <voice-picker-dialog v-model="voiceId" v-model:open="open" />
</template>

<script setup lang="ts">
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import VoicePickerDialog from './voice-picker-dialog.vue';
import { useStudioStore } from '@/stores';

const voiceId = defineModel<string>({ required: true });

const { availableVoices } = storeToRefs(useStudioStore());
const open = ref(false);
const selected = computed(() => availableVoices.value.get(voiceId.value));
</script>

<style lang="scss" scoped>
.voice-choice {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  min-height: 48px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-control);
  background: var(--bg-field);
  color: var(--text-secondary);
  font-size: var(--font-size-md);
  white-space: nowrap;

  &:hover {
    border-color: var(--color-primary);
  }

  strong {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-primary);
  }

  &__avatar {
    flex: none;
    width: 38px;
  }

  &__action {
    color: var(--color-primary);
    margin-left: auto;
  }

  > span:only-of-type {
    margin-right: auto;
  }
}
</style>
