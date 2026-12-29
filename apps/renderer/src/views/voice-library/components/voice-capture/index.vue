<template>
  <div class="voice-capture">
    <div class="voice-capture__row">
      <base-segmented v-model="source" :options="sources" aria-label="采集方式">
        <template #default="{ option }">
          <base-icon :icon="option.value === 'mic' ? 'Mic' : 'Upload'" :size="15" />{{ option.label }}
        </template>
      </base-segmented>
      <base-select v-if="mic" v-model="device" :options="devices" aria-label="选择麦克风（演示）" />
    </div>

    <template v-if="mic">
      <div class="voice-capture__stage">
        <canvas ref="canvas" aria-hidden="true" />
        <div class="voice-capture__clock">00:{{ String(seconds).padStart(2, '0') }} <small>/ 00:30</small></div>
        <base-button v-if="!checked || fault" variant="primary" icon="Mic" :loading="checking" @click="checkDevice">
          {{ checking ? '检测中' : fault ? '重新检测' : '检测麦克风' }}
        </base-button>
        <base-button v-else-if="recording" variant="danger" icon="Square" @click="stop">停止录音</base-button>
        <base-button v-else variant="primary" :icon="ready ? 'RotateCcw' : 'Mic'" @click="start">
          {{ ready ? '重新录制' : '开始录音' }}
        </base-button>
        <small role="status" :class="{ 'base-field-error': error }">{{ hint }}</small>
      </div>
      <div>
        <div class="voice-capture__row">
          <strong>参考朗读文本</strong>
          <base-button
            size="sm"
            variant="ghost"
            icon="RotateCcw"
            :disabled="recording"
            @click="reading = (reading + 1) % texts.length"
            >换一段</base-button
          >
        </div>
        <p>{{ texts[reading] }}</p>
      </div>
    </template>

    <template v-else>
      <button
        class="voice-capture__stage voice-capture__drop"
        type="button"
        @click="picker?.click()"
        @dragover.prevent
        @drop.prevent="selectFile($event.dataTransfer?.files[0])"
      >
        <base-icon icon="Upload" :size="30" />
        <strong>{{ checking ? '正在检查录音…' : sample?.name || '点击选择或拖入音频文件' }}</strong>
        <small>{{ ready ? duration.toFixed(2) + ' 秒 · 点击更换录音' : 'WAV / MP3 · 2–30 秒 · 最大 15 MB' }}</small>
      </button>
      <input
        ref="picker"
        hidden
        type="file"
        accept=".wav,.mp3,audio/wav,audio/mpeg"
        aria-label="上传参考音频"
        @change="selectFile(picker?.files?.[0])"
      />
      <span v-if="error" role="alert" class="base-field-error">{{ error }}</span>
      <audio
        v-if="url"
        :key="url"
        :src="url"
        controls
        aria-label="原声回放"
        @error="error = '无法播放录音，请更换文件。'"
      />
      <small>建议使用 10–20 秒自然说话的单人干声，避免背景音乐、混响和他人插话。</small>
    </template>

    <div class="voice-capture__row">
      <base-select v-if="mic" v-model="scenario" :options="scenarios" aria-label="模拟设备状态" />
      <base-button
        class="voice-capture__next"
        variant="primary"
        :disabled="!ready"
        @click="emits('next', sample, duration)"
        >下一步</base-button
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import { useTheme } from '@/composables';
import { SilkWaveRenderer } from '@/engine/voice-wave/silk-wave';
import { inspectVoiceSample } from '@/utils';
import { useSampleUrl } from '../../composables/use-sample-url';

/**
 * 记录入口只提供模拟时长，不制造虚假的音频文件。
 */
interface Emits {
  /**
   * 导入分支传递真实的本地文件。
   */
  next: [sample: File | undefined, duration: number];
}

const emits = defineEmits<Emits>();
const sources = [
  { value: 'mic', label: '麦克风录制' },
  { value: 'file', label: '上传音频' },
];
const devices = [
  { value: 'default', label: '系统默认麦克风' },
  { value: 'usb', label: 'USB 麦克风（示例）' },
];
const scenarios = [
  { value: 'ok', label: '演示 · 正常输入', message: '' },
  { value: 'missing', label: '演示 · 无设备', message: '未找到麦克风，请连接设备或上传音频。' },
  { value: 'denied', label: '演示 · 权限受限', message: '请在系统隐私设置中允许麦克风访问，然后重新检测。' },
  { value: 'muted', label: '演示 · 已静音', message: '所选麦克风已静音，请解除静音后重试。' },
  { value: 'quiet', label: '演示 · 无输入', message: '未检测到输入，请检查麦克风开关、音量和麦距。' },
  { value: 'busy', label: '演示 · 无法打开', message: '无法打开麦克风，请检查设备占用或切换输入。' },
  { value: 'lost', label: '演示 · 设备断开', message: '麦克风已断开，请重新连接后检测。' },
];
const texts = [
  '下午三点，修表铺刚开门。有人把一只旧怀表放在柜台上，问我还能不能修。我翻到背面，发现上面刻着今天的日期。',
  '雨停的时候，巷子里只剩下屋檐的滴水声。我正准备关窗，忽然听见楼下有人喊我的名字。奇怪，他怎么知道我住在这里？',
  '天快亮了，我们沿着海岸慢慢往前走。你看，远处那座灯塔还亮着。等第一艘船靠岸，我们就能见到他了。',
];

const source = ref('mic');
const mic = computed(() => source.value === 'mic');
const device = ref('default');
const scenario = ref('ok');
const checking = ref(false);
const checked = ref(false);
const error = ref('');
const recording = ref(false);
const duration = ref(0);
const seconds = computed(() => Math.floor(duration.value));
const reading = ref(0);
const picker = useTemplateRef<HTMLInputElement>('picker');
const { themeMode } = useTheme();
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const sample = shallowRef<File>();
const ready = computed(() => duration.value >= 2 && !recording.value && !checking.value && !error.value);
const url = useSampleUrl(() => (ready.value ? sample.value : undefined));
const fault = computed(() => checked.value && scenario.value !== 'ok');
const hint = computed(() => {
  if (error.value) return error.value;
  if (checking.value) return '请说一句话，检查输入信号…';
  if (!checked.value) return '录制前请先检测设备、权限和输入信号';
  if (recording.value && seconds.value >= 25) return '即将达到 30 秒上限，录制将自动停止';
  if (recording.value) return '模拟录制中 · 建议朗读 10–20 秒，满 30 秒自动停止';
  if (ready.value) return '模拟录制完成 · 未采集真实声音';
  return '演示 · 设备可用，权限已允许，检测到输入';
});

let timer: number | undefined;
let version = 0;
let startedAt = 0;

const reset = (): void => {
  version++;
  window.clearInterval(timer);
  sample.value = undefined;
  checking.value = false;
  checked.value = false;
  recording.value = false;
  duration.value = 0;
  error.value = '';
};

const checkDevice = (): void => {
  reset();
  checking.value = true;
  timer = window.setTimeout(() => {
    checking.value = false;
    checked.value = true;
    error.value = scenarios.find((item) => item.value === scenario.value)?.message ?? '';
  }, 700);
};

const elapsed = (): number => Math.min(30, (performance.now() - startedAt) / 1000);

const stop = (): void => {
  duration.value = elapsed();
  window.clearInterval(timer);
  recording.value = false;
  if (duration.value < 2) error.value = '录音不足 2 秒，请重新录制。';
};

const start = (): void => {
  duration.value = 0;
  error.value = '';
  recording.value = true;
  startedAt = performance.now();
  timer = window.setInterval(() => {
    duration.value = elapsed();
    if (duration.value >= 30) stop();
  }, 100);
};

const selectFile = async (file?: File): Promise<void> => {
  if (!file) return;
  if (picker.value) picker.value.value = '';
  reset();
  const current = version;
  checking.value = true;
  try {
    const length = await inspectVoiceSample(file);
    if (current !== version) return;
    duration.value = length;
    sample.value = file;
  } catch (reason) {
    if (current === version) error.value = reason instanceof Error ? reason.message : '无法读取录音，请重新选择。';
  } finally {
    if (current === version) checking.value = false;
  }
};

watch([source, device], reset);
watch(scenario, checkDevice);
watch(
  [canvas, themeMode],
  ([element], _, cleanup) => {
    if (!element) return;
    const wave = new SilkWaveRenderer(element);
    const unwatch = watchEffect(() => {
      wave.setMode(
        fault.value ? 'silent' : recording.value || checking.value ? 'simulating' : ready.value ? 'ready' : 'idle'
      );
    });
    cleanup(() => {
      unwatch();
      wave.dispose();
    });
  },
  { flush: 'post', immediate: true }
);

onBeforeUnmount(reset);
</script>

<style lang="scss" src="./index.scss" scoped></style>
