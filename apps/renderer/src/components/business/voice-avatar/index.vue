<template>
  <span ref="face" class="voice-avatar" :class="{ 'voice-avatar--playing': props.wave }" aria-hidden="true">
    <svg
      class="voice-avatar__wave"
      viewBox="-30 -30 60 60"
      fill="none"
      stroke="currentColor"
      stroke-width="1.65"
      stroke-linecap="round"
    >
      <path ref="bars" :d="idleVoiceWave" />
    </svg>
    <span class="voice-avatar__face">
      <img
        v-if="src && !failed"
        :key="src"
        class="voice-avatar__image"
        :src="src"
        alt=""
        draggable="false"
        @error="failed = true"
      />
      <svg
        v-else
        class="voice-avatar__image voice-avatar--default"
        viewBox="0 0 64 64"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M16 31v-3a16 16 0 0 1 32 0v3" fill="none" stroke="currentColor" stroke-width="3.5" />
        <rect x="12" y="27" width="8" height="13" rx="4" />
        <rect x="44" y="27" width="8" height="13" rx="4" />
        <circle cx="32" cy="29" r="9" />
        <path d="M16 50c1.8-6.4 8-10 16-10s14.2 3.6 16 10c.5 1.8-.8 3-2.6 3H18.6c-1.8 0-3.1-1.2-2.6-3Z" opacity=".8" />
      </svg>
      <slot />
    </span>
  </span>
</template>

<script setup lang="ts">
import { useObjectUrl } from '@/composables';
import { idleVoiceWave, voiceWavePath } from '@/engine/voice-wave';
import type { VoiceWaveSource } from '@/types';

/**
 * 音色头像在无图或加载失败时使用耳机人像。
 */
interface Props {
  /**
   * 自定义头像地址。
   */
  src?: string;
  /**
   * 仅播放时传入声纹数据源。
   */
  wave?: VoiceWaveSource;
}

const props = defineProps<Props>();

const bars = useTemplateRef<SVGPathElement>('bars');
const failed = ref(false);
const face = useTemplateRef<HTMLElement>('face');
const image = shallowRef<Blob>();
const imageUrl = useObjectUrl(() => image.value);
const src = computed(() => (props.src?.startsWith('ark:') ? imageUrl.value : props.src?.trim()));

// 只为进入可见区域的官方头像请求图片。滚出可视区时保留已显示的头像。
watchEffect((onCleanup) => {
  const id = props.src;
  const target = face.value;
  image.value = undefined;
  if (!target || !id?.startsWith('ark:')) return;
  let active = true;
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    void window.electronAPI?.voices
      .media(id, 'avatar')
      .then((file) => {
        if (active) image.value = new Blob([file.bytes], { type: file.type });
      })
      .catch(() => undefined);
  });
  observer.observe(target);
  onCleanup(() => {
    active = false;
    observer.disconnect();
  });
});

watch(src, () => {
  failed.value = false;
});

// 低频采样，交给 SVG 在两次采样间插值，列表不参与逐帧更新。
watchEffect((onCleanup) => {
  const source = props.wave;
  const path = bars.value;
  if (!path || !source || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const spectrum = source === 'preview' ? undefined : new Uint8Array(source.frequencyBinCount);
  const draw = (): void => {
    if (spectrum && source !== 'preview') source.getByteFrequencyData(spectrum);
    path.setAttribute('d', voiceWavePath(performance.now() / 1000, spectrum));
  };

  draw();
  const timer = window.setInterval(draw, 100);
  onCleanup(() => {
    window.clearInterval(timer);
    path.setAttribute('d', idleVoiceWave);
  });
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
