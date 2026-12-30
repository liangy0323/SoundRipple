<template>
  <div class="voice-choice">
    <voice-preview-avatar v-if="selected" class="voice-choice__avatar" :voice="selected" />
    <button id="character-voice" type="button" class="voice-choice__pick" aria-haspopup="dialog" @click="handleOpen">
      <template v-if="selected">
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
  </div>
  <voice-preview-player class="voice-choice__player" />
  <voice-picker-dialog v-model="voiceId" v-model:open="open" :unavailable-id="props.unavailableId" />
</template>

<script setup lang="ts">
import VoicePickerDialog from './voice-picker-dialog.vue';
import VoicePreviewAvatar from './voice-preview-avatar.vue';
import VoicePreviewPlayer from './voice-preview-player.vue';
import { useVoicePreview } from '@/composables';
import { useStudioStore } from '@/stores';

const voiceId = defineModel<string>({ required: true });

/**
 * 角色表单中的音色选择。
 */
interface Props {
  /**
   * 旧版本绑定已失效，不能通过同一标识静默切换到新样音。
   */
  unavailableId?: string;
}

const props = defineProps<Props>();
const { stop } = useVoicePreview();
const { availableVoices } = storeToRefs(useStudioStore());
const open = ref(false);
const selected = computed(() =>
  voiceId.value === props.unavailableId ? undefined : availableVoices.value.get(voiceId.value)
);

const handleOpen = (): void => {
  stop();
  open.value = true;
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
