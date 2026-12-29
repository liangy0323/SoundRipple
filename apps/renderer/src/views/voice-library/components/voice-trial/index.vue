<template>
  <div class="voice-trial">
    <div class="voice-trial__row">
      <label for="voice-line">自定义台词</label>
      <base-button size="sm" variant="ghost" @click="line = example">使用示例台词</base-button>
    </div>
    <base-textarea
      id="voice-line"
      v-model="line"
      :rows="3"
      placeholder="写一句原声中没有的台词，听听这个角色会怎么说。"
    />
    <div class="voice-trial__row">
      <small>演示 · 音色已就绪，试听和后续配音共用该音色</small>
      <small :class="{ 'base-field-error': length > 10000 }">含提示词 {{ length }} / 10000</small>
    </div>
    <div class="voice-trial__row voice-trial__result">
      <voice-avatar class="voice-trial__avatar" :src="props.avatar" :wave="playing ? 'preview' : undefined" />
      <div>
        <strong>{{ props.name }}</strong>
        <small role="status">{{
          playing
            ? '正在演示播放 · 无声'
            : heard
              ? '无声演示完成，可重新试听或保存演示音色'
              : '生成试听 · ¥1.00 / 分钟，按原始输出时长计费'
        }}</small>
      </div>
      <base-button v-if="heard && !playing" icon="Play" @click="play">回放演示</base-button>
      <base-button :disabled="!line.trim() || length > 10000 || playing" @click="confirming = true">{{
        heard ? '重新生成' : '生成试听'
      }}</base-button>
    </div>
    <footer class="voice-trial__row">
      <base-button icon="RotateCcw" @click="emits('restart')">重新采集</base-button>
      <base-button variant="primary" :disabled="!heard || playing" @click="emits('save')">保存音色</base-button>
    </footer>
    <base-dialog v-model="confirming" title="确认生成试听">
      正式接入后，每次生成将按原始输出时长以 ¥1.00 /
      分钟单独计费，回放已有结果免费。本次仅演示播放过程，不会上传或扣费。
      <template #footer>
        <base-button @click="confirming = false">取消</base-button>
        <base-button variant="primary" @click="play">确认演示</base-button>
      </template>
    </base-dialog>
  </div>
</template>

<script setup lang="ts">
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';

/**
 * 注册就绪后进入试听。
 */
interface Props {
  /**
   * 本次验收的音色名称。
   */
  name: string;
  /**
   * 与音色资料、列表共用头像。
   */
  avatar?: string;
  /**
   * 开始回放原声时中止试听。
   */
  playingOriginal: boolean;
}

const props = defineProps<Props>();

/**
 * 演示操作不调用方舟。
 */
interface Emits {
  /**
   * 放弃候选并回到采集。
   */
  restart: [];
  /**
   * 试听后保留到本次会话。
   */
  save: [];
  /**
   * 播放时停止原声。
   */
  play: [];
}

const emits = defineEmits<Emits>();
const example = '你把表留在这里，明天上午再过来吧。等等，这只表是谁送给你的？';
const line = ref('');
const length = computed(() => Array.from('说话人使用@音频1。只读冒号后的台词。\n说话人：' + line.value.trim()).length);
const confirming = ref(false);
const heard = ref(false);
const playing = ref(false);
let timer: number | undefined;

const reset = (): void => {
  window.clearTimeout(timer);
  playing.value = false;
  heard.value = false;
};

const play = (): void => {
  emits('play');
  confirming.value = false;
  playing.value = true;
  timer = window.setTimeout(() => {
    playing.value = false;
    heard.value = true;
  }, 2200);
};

watch(
  () => props.playingOriginal,
  (original) => {
    if (original && playing.value) {
      window.clearTimeout(timer);
      playing.value = false;
    }
  }
);

watch(line, reset);
onBeforeUnmount(reset);
</script>

<style lang="scss" scoped>
.voice-trial {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  &__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  &__result {
    background: var(--voice-studio-bg);
    border-radius: var(--radius-lg);
    padding: 14px;
    margin-block: 6px;
    div {
      flex: 1;
      min-width: 0;
    }
    strong {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  &__avatar {
    width: 54px;
  }
  small:not(.base-field-error) {
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
  }
}
</style>
