<template>
  <aside class="voice-player" aria-label="音色试听">
    <voice-avatar class="voice-player__avatar" :src="props.voice.avatar" :wave="wave" />
    <div class="voice-player__info">
      <strong :title="props.voice.name">{{ props.voice.name }}</strong>
      <span role="status" :title="hint">{{ hint }}</span>
    </div>

    <template v-if="url">
      <audio
        ref="player"
        hidden
        :src="url"
        :volume="volume / 100"
        @durationchange="handleDuration"
        @playing="handlePlaying"
        @pause="handlePause"
        @waiting="wave = undefined"
        @error="handleError"
        @ended="handleEnded"
      />
      <base-button
        class="voice-player__toggle"
        variant="primary"
        :aria-label="playing ? '暂停试听' : '播放试听'"
        @click="handleToggle"
      >
        <base-icon :icon="playing ? 'Pause' : 'Play'" :size="14" fill="currentColor" />
      </base-button>
      <span class="voice-player__time">{{ clock(position) }}</span>
      <base-slider
        class="voice-player__seek"
        :model-value="position"
        :max="duration"
        :step="0.01"
        :disabled="!duration"
        aria-label="试听进度"
        :aria-valuetext="clock(position) + ' / ' + clock(duration)"
        @update:model-value="handleSeek"
      />
      <span class="voice-player__time">{{ clock(duration) }}</span>
      <div class="voice-player__volume">
        <base-button
          variant="icon"
          :icon="volume ? 'Volume2' : 'VolumeX'"
          :aria-label="volume ? '静音' : '取消静音'"
          @click="handleMute"
        />
        <base-slider v-model="volume" aria-label="试听音量" :aria-valuetext="volume + '%'" />
      </div>
    </template>
    <div
      v-else-if="!official && !clone"
      class="voice-player__progress"
      aria-hidden="true"
      @animationend="emits('close')"
    />
    <base-button
      v-if="!props.inline"
      class="voice-player__close"
      variant="icon"
      icon="X"
      aria-label="关闭试听"
      @click="emits('close')"
    />
  </aside>
</template>

<script setup lang="ts">
import { useStudioStore } from '@/stores';
import VoiceAvatar from '../voice-avatar/index.vue';
import { useObjectUrl } from '@/composables';
import type { Voice, VoiceWaveSource } from '@/types';

const wave = defineModel<VoiceWaveSource>('wave');

/**
 * 当前试听对象。
 */
interface Props {
  /**
   * 内置音色使用官方样例，本地录音回放参考原声。
   */
  voice: Voice;
  /** 验收时不自动播放。 */
  inline?: boolean;
  /** 试听来源。 */
  label?: string;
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
  play: [];
}

const emits = defineEmits<Emits>();

const { previewVolume, previewMuted } = storeToRefs(useStudioStore());
const player = useTemplateRef<HTMLAudioElement>('player');
const official = props.voice.id.startsWith('ark:');
const clone = !!props.voice.clone;
const label = props.label ?? (official ? '官方试听' : clone ? '克隆试听' : '参考原声');
const sample = shallowRef<Blob>();
const url = useObjectUrl(() => props.voice.sample ?? sample.value);
const hint = ref(official || clone ? '正在加载试听…' : props.voice.sample ? label : '示例音色 · 无声预览');
const playing = ref(false);
const position = ref(0);
const duration = ref(0);
let frame = 0;
let disposed = false;
let context: AudioContext | undefined;
let analyser: AnalyserNode | undefined;

const volume = computed({
  get: () => (previewMuted.value ? 0 : previewVolume.value),
  set: (value: number) => {
    previewVolume.value = value;
    previewMuted.value = false;
  },
});

const clock = (seconds: number): string =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)].map((unit) => String(unit).padStart(2, '0')).join(':');

const handleDuration = (): void => {
  const value = player.value?.duration;
  duration.value = value && Number.isFinite(value) ? value : 0;
};

const handleSeek = (seconds: number): void => {
  if (!player.value) return;
  player.value.currentTime = seconds;
  position.value = seconds;
};

const handleMute = (): void => {
  if (!previewVolume.value) previewVolume.value = 100;
  else previewMuted.value = !previewMuted.value;
};

const handleToggle = async (): Promise<void> => {
  const audio = player.value;
  if (!audio) return;
  if (!audio.paused) {
    audio.pause();
    return;
  }
  try {
    await audio.play();
  } catch (error) {
    if (disposed) return;
    hint.value =
      error instanceof DOMException && error.name === 'NotAllowedError' ? '请点击播放' : label + '暂时无法播放';
  }
};

// 短样音仅靠 timeupdate 会明显跳动，播放时单独刷新进度条。
const updatePosition = (): void => {
  const audio = player.value;
  if (!audio || audio.paused) return;
  position.value = audio.currentTime;
  frame = requestAnimationFrame(updatePosition);
};

const handlePause = (): void => {
  cancelAnimationFrame(frame);
  playing.value = false;
  wave.value = undefined;
};

const handleEnded = (): void => {
  handlePause();
  if (props.inline) position.value = 0;
  else emits('close');
};

const handlePlaying = (): void => {
  const audio = player.value;
  if (!audio || audio.paused) return;
  playing.value = true;
  emits('play');
  cancelAnimationFrame(frame);
  updatePosition();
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
  hint.value = analyser ? label : label + ' · 模拟声纹';
  wave.value = analyser ?? 'preview';
};

const handleError = (): void => {
  handlePause();
  hint.value = label + '暂时无法播放';
};

onMounted(async () => {
  if (official || clone) {
    try {
      const file = await window.electronAPI!.voices.media(props.voice.id, 'sample');
      if (disposed) return;
      sample.value = new Blob([file.bytes], { type: file.type });
      await nextTick();
      if (disposed || !player.value) return;
    } catch {
      hint.value = '试听加载失败，请检查网络或重新同步';
      return;
    }
  }
  if (!player.value) {
    wave.value = 'preview';
    return;
  }
  if (!props.inline) await handleToggle();
});

onBeforeUnmount(() => {
  disposed = true;
  handlePause();
  player.value?.pause();
  void context?.close();
});
defineExpose({ pause: (): void => player.value?.pause() });
</script>

<style lang="scss" src="./index.scss" scoped></style>
