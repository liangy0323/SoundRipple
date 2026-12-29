<template>
  <aside class="voice-player" aria-label="音色试听">
    <voice-avatar class="voice-player__avatar" :src="props.voice.avatar" :wave="wave" />
    <strong>{{ props.voice.name }}</strong>
    <template v-if="url">
      <span role="status">{{ hint }}</span>
      <audio
        ref="player"
        :src="url"
        controls
        aria-label="试听参考原声"
        @playing="handlePlaying"
        @pause="wave = undefined"
        @waiting="wave = undefined"
        @error="handleError"
        @ended="emits('close')"
      />
    </template>
    <template v-else>
      <span>示例音色 · 无声预览</span>
      <div class="voice-player__progress" aria-hidden="true" @animationend="emits('close')" />
    </template>
    <base-button variant="icon" icon="X" aria-label="关闭试听" @click="emits('close')" />
  </aside>
</template>

<script setup lang="ts">
import VoiceAvatar from '../voice-avatar/index.vue';
import { useSampleUrl } from '../../composables/use-sample-url';
import type { Voice, VoiceWaveSource } from '@/types';

const wave = defineModel<VoiceWaveSource>('wave');

/**
 * 当前试听对象。
 */
interface Props {
  /**
   * 仅导入的演示条目附带参考原声。
   */
  voice: Voice;
}

const props = defineProps<Props>();

/**
 * 停止播放并释放本地地址。
 */
interface Emits {
  /**
   * 播放结束或用户关闭。
   */
  close: [];
}

const emits = defineEmits<Emits>();

const player = useTemplateRef<HTMLAudioElement>('player');
const url = useSampleUrl(() => props.voice.sample);
const hint = ref('参考原声');
let context: AudioContext | undefined;
let analyser: AnalyserNode | undefined;

const handlePlaying = (): void => {
  const audio = player.value;
  if (!audio || audio.paused) return;
  // 频谱分析走旁路。音频上下文不可用时保留原生播放。
  if (!context) {
    try {
      context = new AudioContext();
      if (context.state === 'running') {
        const source = context.createMediaElementSource(audio);
        source.connect(context.destination);
        analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.55;
        source.connect(analyser);
      }
    } catch (error) {
      console.warn('无法分析试听频谱，改用预览声纹。', error);
      analyser = undefined;
    }
  }
  hint.value = analyser ? '参考原声' : '参考原声 · 模拟声纹';
  wave.value = analyser ?? 'preview';
};

const handleError = (): void => {
  wave.value = undefined;
  hint.value = '原声暂时无法播放';
};

onMounted(async () => {
  if (!player.value) {
    wave.value = 'preview';
    return;
  }
  try {
    await player.value.play();
  } catch (error) {
    if (!player.value) return;
    hint.value = error instanceof DOMException && error.name === 'NotAllowedError' ? '请点击播放' : '原声暂时无法播放';
  }
});

onBeforeUnmount(() => {
  wave.value = undefined;
  player.value?.pause();
  void context?.close();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
