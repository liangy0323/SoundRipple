<template>
  <button
    type="button"
    class="voice-preview-avatar"
    :title="title"
    :aria-label="title"
    :aria-pressed="isActive"
    :disabled="!canPlay"
    @click="handlePreview"
  >
    <voice-avatar :src="props.voice?.avatar" :wave="isActive ? wave : undefined">
      <span v-if="canPlay" class="voice-preview-avatar__icon">
        <base-icon :icon="isActive ? 'Square' : 'Play'" :size="13" fill="currentColor" />
      </span>
    </voice-avatar>
  </button>
</template>

<script setup lang="ts">
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import { useVoicePreviewControls } from '@/composables';
import type { Voice } from '@/types';

/**
 * 头像只控制试听，与旁边用于选择或更换音色的按钮相互独立。
 */
interface Props {
  /**
   * 未选声或原绑定失效时只显示默认头像。
   */
  voice?: Voice;
  /**
   * 在制作台的试听按钮上标明角色名称。
   */
  label?: string;
}

const props = defineProps<Props>();
const { current, wave, play, stop } = useVoicePreviewControls();

// 一个音色可分配给多个角色，声纹只跟随点下的头像。
const key = Symbol();
const canPlay = computed(() => !!props.voice && !props.voice.preview && props.voice.hasSample !== false);
const isActive = computed(() => current.value?.key === key);
const title = computed(() => {
  const name = [props.label, props.voice?.name].filter(Boolean).join(' · ');
  return canPlay.value ? (isActive.value ? '停止试听' : '试听') + name : name + ' 暂无试听';
});

const handlePreview = (): void => {
  if (isActive.value) stop();
  else if (canPlay.value && props.voice) play(props.voice, key);
};

// 旧绑定被替换、撤销或样音失效时立即卸载播放器，避免迟到的下载回放旧样音。
const stopIfActive = (): void => {
  if (isActive.value) stop();
};

watch([() => props.voice?.id, () => props.voice?.clone?.trialRevision, canPlay], stopIfActive);
onBeforeUnmount(stopIfActive);
</script>

<style lang="scss" scoped>
.voice-preview-avatar {
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;

  &:disabled {
    cursor: default;
  }

  &__icon {
    display: grid;
    place-items: center;
    position: absolute;
    inset: 0;
    color: var(--color-white);
    background: color-mix(in srgb, var(--color-black) 36%, transparent);
  }
}
</style>
