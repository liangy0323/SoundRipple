<template>
  <div class="voice-capture">
    <div class="voice-capture__row">
      <base-segmented v-model="source" :options="sources" aria-label="采集方式">
        <template #default="{ option }">
          <base-icon :icon="option.value === 'mic' ? 'Mic' : 'Upload'" :size="15" />{{ option.label }}
        </template>
      </base-segmented>
      <base-select v-if="mic" v-model="device" :options="devices" aria-label="选择麦克风" :disabled="recording" />
    </div>

    <template v-if="mic">
      <div class="voice-capture__stage">
        <canvas ref="canvas" aria-hidden="true" />
        <div class="voice-capture__clock">00:{{ String(seconds).padStart(2, '0') }} <small>/ 00:30</small></div>
        <base-button v-if="!checked" variant="primary" icon="Mic" :loading="checking" @click="checkDevice">
          {{ checking ? '检测中' : ready ? '重新录制' : error ? '重新检测' : '检测麦克风' }}
        </base-button>
        <base-button v-else-if="recording" variant="danger" icon="Square" @click="stop">停止录音</base-button>
        <base-button v-else variant="primary" icon="Mic" @click="start">开始录音</base-button>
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
      <small>建议使用 10–20 秒自然说话的单人干声，避免背景音乐、混响和他人插话。</small>
    </template>

    <voice-player v-if="preview" class="voice-capture__player" inline :voice="preview" />
    <div class="voice-capture__row">
      <base-button v-if="mic && (checking || (checked && !recording))" variant="ghost" @click="reset"
        >停止检测</base-button
      >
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
import { VoiceRecorder } from '@/engine/voice-wave/recorder';
import { SilkWaveRenderer } from '@/engine/voice-wave/silk-wave';
import VoicePlayer from '@/components/business/voice-player/index.vue';
import { useTheme } from '@/composables';
import { useSettingsStore } from '@/stores';
import { inspectVoiceSample } from '@/utils';
import type { Voice } from '@/types';

/**
 * 通过本地格式、时长和内容检查后才进入授权。
 */
interface Emits {
  /**
   * 两种来源都传递可回放的录音。
   */
  next: [sample: File | undefined, duration: number];
}

const emits = defineEmits<Emits>();
const { themeMode } = useTheme();
const { isSettingsOpen } = storeToRefs(useSettingsStore());

const sources = [
  { value: 'mic', label: '麦克风录制' },
  { value: 'file', label: '上传音频' },
];
const defaultDevice = { value: 'default', label: '系统默认麦克风' };
const devices = ref([defaultDevice]);
const texts = [
  '下午三点，修表铺刚开门。有人把一只旧怀表放在柜台上，问我还能不能修。我翻到背面，发现上面刻着今天的日期。',
  '雨停的时候，巷子里只剩下屋檐的滴水声。我正准备关窗，忽然听见楼下有人喊我的名字。奇怪，他怎么知道我住在这里？',
  '天快亮了，我们沿着海岸慢慢往前走。你看，远处那座灯塔还亮着。等第一艘船靠岸，我们就能见到他了。',
];

const source = ref('mic');
const mic = computed(() => source.value === 'mic');
const device = ref('default');
const warning = ref('');
const checking = ref(false);
const checked = ref(false);
const error = ref('');
const recording = ref(false);
const duration = ref(0);
const seconds = computed(() => Math.floor(duration.value));
const reading = ref(0);
const picker = useTemplateRef<HTMLInputElement>('picker');
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const sample = shallowRef<File>();
const ready = computed(() => !!sample.value && !checking.value && !error.value);
const preview = computed<Voice | undefined>(() =>
  sample.value
    ? { id: 'original', source: 'clone', name: sample.value.name, sample: sample.value, age: '', gender: '', style: '' }
    : undefined
);
const hint = computed(() => {
  if (error.value) return error.value;
  if (recording.value && seconds.value >= 25) return '即将达到 30 秒上限，录制将自动停止';
  if (warning.value) return warning.value;
  if (checking.value) return '请说一句话，检查输入信号…';
  if (recording.value) return '正在录制 · 建议朗读 10–20 秒，满 30 秒自动停止';
  if (checked.value) return '已检测到声音，请点击开始录音';
  return ready.value ? '录制完成，请回听确认声音清晰。' : '录制前请先检测设备、权限和输入信号';
});

let version = 0;
let recorder: VoiceRecorder | undefined;
let wave: SilkWaveRenderer | undefined;
let timeout: number | undefined;
let idle: number | undefined;

const reset = (): void => {
  version++;
  window.clearTimeout(timeout);
  window.clearTimeout(idle);
  recorder?.close();
  recorder = undefined;
  checking.value = checked.value = recording.value = false;
  sample.value = undefined;
  duration.value = 0;
  warning.value = error.value = '';
};

const fail = (message: string): void => {
  reset();
  error.value = message;
};

const refreshDevices = async (): Promise<void> => {
  if (!navigator.mediaDevices) return;
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
    (item) => item.kind === 'audioinput' && item.deviceId && !['default', 'communications'].includes(item.deviceId)
  );
  devices.value = [
    defaultDevice,
    ...inputs.map((item, i) => ({ value: item.deviceId, label: item.label || '麦克风 ' + (i + 1) })),
  ];
};

const stop = (): void => {
  if (!recording.value || !recorder) return;
  try {
    void selectFile(recorder.finish());
    if (isSettingsOpen.value) warning.value = '进入设置时已停止录音，请回听确认。';
  } catch (e) {
    fail(e instanceof Error ? e.message : '录制中断，请重新检测。');
  }
};

const start = (): void => {
  try {
    if (!recorder) return;
    recorder.start();
    recording.value = true;
    warning.value = '';
    window.clearTimeout(idle);
  } catch {
    fail('设备已断开，请重新检测。');
  }
};

const checkDevice = async (): Promise<void> => {
  if (isSettingsOpen.value) return;
  reset();
  const current = version;
  checking.value = true;
  const input = (recorder = new VoiceRecorder());
  let voiced = 0;
  let lastSound = performance.now();
  let clipping = 0;
  try {
    await input.open(
      device.value,
      (rms, length, peak) => {
        if (current !== version) return;
        wave?.setPeak(peak);
        const now = performance.now();
        if (rms > 0.006) {
          voiced++;
          lastSound = now;
        }
        if (peak > 0.995) clipping = now + 1200;
        warning.value =
          now - lastSound > 3000
            ? '输入过小，请检查静音开关、输入音量和麦距。'
            : clipping > now
              ? '音量过大，请稍微远离麦克风。'
              : '';
        if (checking.value && voiced >= 4) {
          checking.value = false;
          checked.value = true;
          idle = window.setTimeout(() => fail('检测已暂停，请重新检测。'), 60000);
        }
        if (recording.value) {
          if (length - duration.value >= 0.08) duration.value = length;
          if (length >= 30) stop();
        }
      },
      (message) => {
        if (current === version) fail(message);
      }
    );
    if (current !== version) return;
    timeout = window.setTimeout(() => {
      if (checking.value) fail('未检测到持续输入，请检查设备静音、音量或更换麦克风。');
    }, 12000);
    await refreshDevices();
  } catch (reason) {
    if (current !== version) return;
    const messages: Record<string, string> = {
      NotAllowedError: '麦克风访问被拒绝，请在系统隐私设置中开启权限后重试。',
      NotFoundError: '未找到麦克风，请连接设备或上传音频。',
      OverconstrainedError: '所选麦克风不可用，请重新选择设备。',
      NotReadableError: '无法打开麦克风，请检查设备是否被占用。',
    };
    fail(reason instanceof Error ? (messages[reason.name] ?? reason.message) : '检测失败，请重新选择麦克风。');
    void refreshDevices().catch(() => undefined);
  }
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

const handleDeviceChange = async (): Promise<void> => {
  const current = version;
  await refreshDevices().catch(() => undefined);
  if (current !== version || !recorder) return;
  if (device.value === 'default' || !devices.value.some((item) => item.value === device.value))
    fail('输入设备发生变化，请重新检测。');
};

watch([source, device], reset);

// 设置会隐藏采集页但不会卸载它。切换前同步释放音轨，已停止的样本仍可完成本地校验。
watch(
  isSettingsOpen,
  (open) => {
    if (!open || !recorder) return;
    if (recording.value) stop();
    else reset();
  },
  { flush: 'sync' }
);

watch(
  canvas,
  (element, _, cleanup) => {
    if (!element) return;
    const renderer = (wave = new SilkWaveRenderer(element));
    const stopTheme = watch(themeMode, () => renderer.syncPalette(), { flush: 'post' });
    const unwatch = watchEffect(() =>
      renderer.setMode(
        error.value
          ? 'silent'
          : (checking.value || checked.value) && recorder
            ? 'recording'
            : ready.value
              ? 'ready'
              : 'idle'
      )
    );
    cleanup(() => {
      stopTheme();
      unwatch();
      renderer.dispose();
      wave = undefined;
    });
  },
  { flush: 'post', immediate: true }
);

onMounted(() => {
  void refreshDevices().catch(() => undefined);
  navigator.mediaDevices?.addEventListener('devicechange', handleDeviceChange);
  window.addEventListener('pagehide', reset);
});

onBeforeUnmount(() => {
  navigator.mediaDevices?.removeEventListener('devicechange', handleDeviceChange);
  window.removeEventListener('pagehide', reset);
  reset();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
