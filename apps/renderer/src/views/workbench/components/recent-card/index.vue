<template>
  <article class="recent-card">
    <button
      class="recent-card__main"
      type="button"
      :title="props.episode.dramaTitle + ' · ' + props.episode.episodeTitle"
      @click="emits('open')"
    >
      <novel-cover class="recent-card__cover" :cover="props.episode.cover" :title="props.episode.dramaTitle" />
      <span class="recent-card__caption">
        <strong>{{ props.episode.dramaTitle }}</strong>
        <span>{{ props.episode.episodeTitle }}</span>
        <small>{{ props.episode.edited }}</small>
      </span>
    </button>
    <base-popover>
      <template #trigger="{ target }">
        <base-button
          class="recent-card__more"
          :popovertarget="target"
          variant="icon"
          size="sm"
          icon="Ellipsis"
          :aria-label="'更多操作，' + props.episode.dramaTitle"
        />
      </template>
      <template #default="{ close }">
        <base-button size="sm" variant="ghost" icon="Settings2" @click="handleEdit(close)">编辑名称与封面</base-button>
      </template>
    </base-popover>

    <div class="recent-card__footer">
      <div v-if="duration" class="recent-card__audio">
        <button
          class="recent-card__play"
          type="button"
          :aria-label="(isPlaying ? '暂停' : '回听') + props.episode.dramaTitle"
          title="回听交互预览（无声）"
          @click="handlePlay"
        >
          <base-icon :icon="isPlaying ? 'Pause' : 'Play'" :size="13" fill="currentColor" />
        </button>
        <div class="recent-card__wave" :style="{ '--played': (position / duration) * 100 + '%' }">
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
            <path class="recent-card__progress" :d="wavePath" />
          </svg>
          <input
            v-model.number="position"
            type="range"
            min="0"
            :max="duration"
            step="0.1"
            :aria-label="props.episode.dramaTitle + '回听进度'"
            :aria-valuetext="timeText"
          />
        </div>
        <span class="recent-card__time">{{ timeText }}</span>
      </div>
      <span v-else class="recent-card__empty">尚未生成音频</span>
      <button type="button" class="recent-card__resume" @click="emits('open')">
        {{ props.episode.duration || props.episode.script ? '继续制作' : '添加原稿'
        }}<base-icon icon="ArrowRight" :size="15" />
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import type { RecentEpisode } from '@/types';

const playing = defineModel<string>('playing', { required: true });

/**
 * 作品摘要和继续制作始终指向同一集。
 */
interface Props {
  /**
   * 当前回听与编辑的单集。
   */
  episode: RecentEpisode;
}

const props = defineProps<Props>();

/**
 * 作品跳转和资料修改由工作台统一处理。
 */
interface Emits {
  /**
   * 打开当前单集。
   */
  open: [];
  /**
   * 修改作品信息。
   */
  edit: [];
}

const emits = defineEmits<Emits>();

const gradientId = useId();
const position = ref(0);
let timer: ReturnType<typeof setInterval> | undefined;

const duration = computed(() => props.episode.duration ?? 0);
const isPlaying = computed(() => playing.value === props.episode.id);
const timeText = computed(() => {
  const seconds = Math.floor(position.value || (isPlaying.value ? 0 : duration.value));
  return [Math.floor(seconds / 60), seconds % 60].map((unit) => String(unit).padStart(2, '0')).join(':');
});

// 预览波形使用连续包络，静音段保持细线，靠近末端的波峰更明显。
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

const handlePlay = (): void => {
  if (position.value >= duration.value) position.value = 0;
  playing.value = isPlaying.value ? '' : props.episode.id;
};

const handleEdit = (close: () => void): void => {
  close();
  emits('edit');
};

// 只模拟预览时钟，不创建后台音频任务。
watch(isPlaying, (active) => {
  clearInterval(timer);
  if (!active) return;
  timer = setInterval(() => {
    position.value += 0.1;
    if (position.value >= duration.value) {
      playing.value = '';
      position.value = 0;
    }
  }, 100);
});

onBeforeUnmount(() => clearInterval(timer));
</script>

<style lang="scss" src="./index.scss" scoped></style>
