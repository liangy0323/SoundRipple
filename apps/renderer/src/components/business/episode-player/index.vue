<template>
  <div class="episode-player" :class="{ 'episode-player--compact': props.compact }">
    <audio
      v-if="props.master"
      ref="audio"
      hidden
      :src="'soundripple://master/' + props.master.id"
      :preload="props.compact ? 'none' : 'metadata'"
      :volume="muted ? 0 : volume / 100"
      @loadedmetadata="handleReady"
      @timeupdate="handleTime"
      @seeked="handleTime"
      @pause="handlePause"
      @ended="handleEnded"
      @error="handleError"
    />
    <button
      class="episode-player__play"
      type="button"
      :aria-label="(failed ? '重试回听' : active ? '暂停' : '回听') + props.title"
      :title="!props.master ? '回听交互预览（无声）' : failed ? '重试回听' : active ? '暂停' : '播放整集'"
      @click="handleToggle"
    >
      <base-icon
        :icon="failed ? 'RefreshCw' : active ? 'Pause' : 'Play'"
        :size="13"
        :fill="failed ? 'none' : 'currentColor'"
      />
    </button>
    <span v-if="failed" class="episode-player__error" role="alert">
      {{ props.compact ? '暂时无法播放' : '成片读取失败，请检查工作目录，点击左侧按钮重试。' }}
    </span>
    <template v-else>
      <span v-if="!props.compact">{{ clock(position) }}</span>
      <div v-if="props.compact" class="episode-player__wave" :style="{ '--played': (position / duration) * 100 + '%' }">
        <svg viewBox="0 0 160 30" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient :id="gradientId">
              <stop stop-color="currentColor" stop-opacity="0" />
              <stop offset=".2" stop-color="currentColor" stop-opacity=".85" />
              <stop offset=".93" stop-color="currentColor" />
              <stop offset="1" stop-color="currentColor" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path :fill="'url(#' + gradientId + ')'" :d="wavePath" />
          <path class="episode-player__progress" :d="wavePath" />
        </svg>
        <input
          :value="position"
          type="range"
          min="0"
          :max="duration"
          step="0.1"
          :aria-label="props.title + '回听进度'"
          :aria-valuetext="timeText"
          @input="handleSeek(($event.target as HTMLInputElement).valueAsNumber)"
        />
      </div>
      <base-slider
        v-else
        :model-value="position"
        :max="duration"
        :step="0.1"
        aria-label="整集回听进度"
        :aria-valuetext="timeText"
        @update:model-value="handleSeek"
      />
      <span>{{ clock(props.compact && (active || position) ? position : duration) }}</span>
      <template v-if="!props.compact">
        <base-button
          variant="icon"
          :popovertarget="volumeId"
          :icon="muted || !volume ? 'VolumeX' : 'Volume2'"
          :aria-label="'调节音量，当前 ' + level + '%'"
          :title="'音量 ' + level + '%'"
        />
        <div :id="volumeId" class="base-layer episode-player__volume" popover="auto" role="group" aria-label="音量控制">
          <base-button
            variant="icon"
            size="sm"
            :icon="level ? 'Volume2' : 'VolumeX'"
            :aria-label="level ? '静音' : '取消静音'"
            :title="level ? '静音' : '取消静音'"
            @click="handleMute"
          />
          <base-slider
            :model-value="level"
            aria-label="成片音量"
            :aria-valuetext="level + '%'"
            @update:model-value="handleVolume"
          />
          <span>{{ level }}%</span>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { playbackLine } from './playback-line';
import type { ProductionMaster } from '@soundripple/shared';

const playing = defineModel<string>('playing', { default: '' });

/**
 * 工作台和制作台只使用已发布成片的受管地址，不向页面传输整集二进制数据。
 */
interface Props {
  /**
   * 用作播放互斥标记的单集标识。
   */
  episodeId: string;
  /**
   * 播放按钮与进度条的无障碍名称。
   */
  title: string;
  /**
   * 已核验的成片。切换版本时父组件按成片标识重新挂载。
   */
  master?: ProductionMaster;
  /**
   * 工作台卡片将进度显示为可拖动的声波。
   */
  compact?: boolean;
  /**
   * 只有开发样例能使用无声预览时长。
   */
  sampleSeconds?: number;
}

const props = defineProps<Props>();

/**
 * 引用的文件可能在播放前被外部移除，页面交给工作区核对当前成片。
 */
interface Emits {
  /**
   * 本次读取失败的受管成片标识。
   */
  unavailable: [id: string];
  /** 成片回听或拖动时，通知阅读器当前句序号。 */
  line: [index: number];
}

const emits = defineEmits<Emits>();
const gradientId = useId();
const volumeId = useId();
const audio = useTemplateRef<HTMLAudioElement>('audio');
const position = ref(0);
const failed = ref(false);
const volume = ref(100);
const muted = ref(false);
const level = computed(() => (muted.value ? 0 : volume.value));
const active = computed(() => playing.value === props.episodeId);
const duration = computed(() => (props.master ? props.master.durationMs / 1000 : (props.sampleSeconds ?? 0)));

const clock = (seconds: number): string =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)].map((unit) => String(unit).padStart(2, '0')).join(':');

const timeText = computed(() => clock(position.value) + ' / ' + clock(duration.value));

// 沿用工作台装饰声波，播放位置由原生媒体事件提供。
const wavePath = computed(() => {
  const phase = duration.value % 11;
  const upper: string[] = [];
  const lower: string[] = [];
  for (let x = 0; x <= 160; x++) {
    const burst = Math.exp(-(((x - 143 + phase) / (12 + phase * 0.5)) ** 2));
    const ripple = Math.sin(x * 0.31 + phase) ** 4 * Math.cos(x * 0.114 + phase) ** 2;
    const height =
      0.65 + ripple * 1.6 + burst * (2 + 10 * Math.cos(x * 0.33 + phase) ** 4 + 2 * Math.sin(x * 1.1) ** 2);
    upper.push(x + ',' + (15 - height).toFixed(1));
    lower.push(x + ',' + (15 + height).toFixed(1));
  }
  return 'M' + upper.join(' ') + ' ' + lower.reverse().join(' ') + 'Z';
});

// 只在跨句时更新剧本。拖动、暂停和后台恢复均按实际媒体位置定位。
let lastLine = -1;
const handleLine = (seconds: number): void => {
  if (props.compact) return;
  const index = playbackLine(props.master?.startsMs, seconds * 1000);
  if (index === lastLine) return;
  lastLine = index;
  emits('line', index);
};

const handleSeek = (seconds: number): void => {
  position.value = Math.min(duration.value, Math.max(0, seconds));
  const player = audio.value;
  if (player?.readyState) player.currentTime = position.value;
  handleLine(position.value);
};

const handleReady = (): void => {
  if (position.value) handleSeek(position.value);
};

const handleTime = (): void => {
  const player = audio.value;
  if (player?.readyState && !player.ended) {
    position.value = player.currentTime;
    if (active.value || position.value) handleLine(position.value);
  }
};

const handlePause = (): void => {
  if (active.value && audio.value?.paused) playing.value = '';
};

const handleEnded = (): void => {
  if (active.value) playing.value = '';
  position.value = 0;
  handleLine(-1);
};

const handleError = (): void => {
  if (failed.value) return;
  if (active.value) playing.value = '';
  failed.value = true;
  handleLine(-1);
  if (props.master) emits('unavailable', props.master.id);
};

const handleVolume = (value: number): void => {
  volume.value = value;
  muted.value = false;
};

const handleMute = (): void => {
  if (!volume.value) handleVolume(100);
  else muted.value = !muted.value;
};

const handleToggle = (): void => {
  if (position.value >= duration.value) handleSeek(0);
  playing.value = active.value ? '' : props.episodeId;
};

watch(active, (enabled, _, onCleanup) => {
  if (!enabled) return;
  const player = audio.value;
  if (player && props.master) {
    let stale = false;
    const timer =
      !props.compact && props.master.startsMs?.length
        ? setInterval(() => {
            if (!player.paused && !player.ended) handleLine(player.currentTime);
          }, 50)
        : undefined;
    onCleanup(() => {
      stale = true;
      clearInterval(timer);
      player.pause();
    });
    if (failed.value) {
      failed.value = false;
      player.load();
    }
    void player.play().catch(() => {
      if (!stale) handleError();
    });
  } else if (!props.master && props.sampleSeconds) {
    const timer = setInterval(() => {
      position.value += 0.1;
      if (position.value >= duration.value) handleEnded();
    }, 100);
    onCleanup(() => clearInterval(timer));
  }
});

onBeforeUnmount(() => {
  if (active.value) playing.value = '';
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
