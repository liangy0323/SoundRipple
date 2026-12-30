import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { nextTick } from 'vue';
import { VoiceRecorder } from '@/engine/voice-wave/recorder';
import { useSettingsStore } from '@/stores';
import VoiceCapture from '@/views/voice-library/components/voice-capture/index.vue';
import { findButton, renderer, TestElement } from './voice-test-renderer';

rs.mock('@/engine/voice-wave/silk-wave', () => ({
  SilkWaveRenderer: class {
    setMode() {}
    setPeak() {}
    dispose() {}
  },
}));

rs.mock('@/components/business/voice-player/index.vue', () => ({ default: () => null }));

let unmount: (() => void) | undefined;

const mount = () => {
  rs.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  rs.stubGlobal('navigator', { mediaDevices: Object.assign(new EventTarget(), { enumerateDevices: async () => [] }) });
  const root = new TestElement('root');
  const pinia = createPinia();
  const settings = useSettingsStore(pinia);
  const next = rs.fn();
  const app = renderer.createApp(VoiceCapture, { onNext: next }).use(pinia);
  app.mount(root);
  unmount = () => app.unmount();
  const click = async (label: string) => {
    const button = findButton(root, label);
    expect(button?.onClick, label).toBeDefined();
    expect(button?.disabled).toBeFalsy();
    button?.onClick?.();
    await nextTick();
  };
  return { settings, next, click, root };
};

afterEach(() => {
  unmount?.();
  unmount = undefined;
  rs.restoreAllMocks();
  rs.unstubAllGlobals();
});

it('系统授权未返回时打开设置，随后授权也不再请求音轨', async () => {
  const { settings, click } = mount();
  const request = rs.fn();
  let allow!: (status: string) => void;
  const permission = new Promise<string>((resolve) => (allow = resolve));
  Object.assign(window, { electronAPI: { voices: { microphone: () => permission } } });
  Object.assign(navigator.mediaDevices, { getUserMedia: request });
  await click('检测麦克风');
  settings.isSettingsOpen = true;
  allow('granted');
  await permission;
  expect(request).not.toHaveBeenCalled();
});

it('检测时打开设置，迟到的音轨立即停止，返回工作区不重新申请', async () => {
  const { settings, click } = mount();
  const stop = rs.fn();
  const stream = { getTracks: () => [{ stop }] };
  let allow!: (value: typeof stream) => void;
  const pending = new Promise<typeof stream>((resolve) => (allow = resolve));
  const request = rs.fn(() => pending);
  Object.assign(navigator.mediaDevices, { getUserMedia: request });
  await click('检测麦克风');
  expect(request).toHaveBeenCalledTimes(1);
  settings.isSettingsOpen = true;
  allow(stream);
  await pending;
  expect(stop).toHaveBeenCalledTimes(1);
  settings.isSettingsOpen = false;
  await nextTick();
  expect(request).toHaveBeenCalledTimes(1);
});

const mockDevice = () => {
  rs.spyOn(VoiceRecorder.prototype, 'open').mockImplementation(async (_, level) => {
    for (let i = 0; i < 4; i++) level(0.1, 0, 0.1);
  });
  rs.spyOn(VoiceRecorder.prototype, 'start').mockImplementation(() => undefined);
  return rs.spyOn(VoiceRecorder.prototype, 'close');
};

it('已检测到输入但未开始录制时，切入设置释放设备，返回后需要重新检测', async () => {
  const { settings, click, root } = mount();
  const close = mockDevice();
  await click('检测麦克风');
  expect(findButton(root, '开始录音')).toBeDefined();
  settings.isSettingsOpen = true;
  expect(close).toHaveBeenCalledTimes(1);
  settings.isSettingsOpen = false;
  await nextTick();
  expect(findButton(root, '检测麦克风')).toBeDefined();
});

it('录制时切入设置先停麦，异步校验完成后原片段仍能进入下一步', async () => {
  const { settings, click, next } = mount();
  const close = mockDevice();
  const file = new File(['RIFF0000WAVE'], '录音.wav');
  rs.spyOn(VoiceRecorder.prototype, 'finish').mockReturnValue(file);
  rs.stubGlobal(
    'OfflineAudioContext',
    class {
      async decodeAudioData() {
        return {
          duration: 3,
          numberOfChannels: 1,
          sampleRate: 24000,
          getChannelData: () => new Float32Array(24000).fill(0.1),
        };
      }
    }
  );
  await click('检测麦克风');
  await click('开始录音');
  settings.isSettingsOpen = true;
  expect(close).toHaveBeenCalledTimes(1);
  settings.isSettingsOpen = false;
  await new Promise((resolve) => setImmediate(resolve));
  await click('下一步');
  expect(next).toHaveBeenCalledWith(file, 3);
});

it('切入设置时片段过短仍会释放设备，也不能跳过采集', async () => {
  const { settings, click, root } = mount();
  const close = mockDevice();
  await click('检测麦克风');
  await click('开始录音');
  settings.isSettingsOpen = true;
  expect(close).toHaveBeenCalledTimes(1);
  settings.isSettingsOpen = false;
  await nextTick();
  expect(findButton(root, '重新检测')).toBeDefined();
  expect(findButton(root, '下一步')?.disabled).toBe(true);
});
