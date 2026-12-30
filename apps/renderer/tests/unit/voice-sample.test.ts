import { afterEach, expect, it, rs } from '@rstest/core';
import { inspectVoiceSample } from '@/utils';

const wav = new File(['RIFF0000WAVE'], '旁白.wav');

const mockDecoder = (duration: number, level = 0.1): void => {
  rs.stubGlobal(
    'OfflineAudioContext',
    class {
      async decodeAudioData() {
        return {
          duration,
          numberOfChannels: 1,
          sampleRate: 24000,
          getChannelData: () => new Float32Array(24000).fill(level),
        };
      }
    }
  );
};

afterEach(() => {
  rs.unstubAllGlobals();
});

it('参考录音允许 2 秒和 30 秒，拒绝越界或无效时长', async () => {
  for (const seconds of [2, 30]) {
    mockDecoder(seconds);
    await expect(inspectVoiceSample(wav)).resolves.toBe(seconds);
  }
  for (const seconds of [1.99, 30.01, NaN]) {
    mockDecoder(seconds);
    await expect(inspectVoiceSample(wav)).rejects.toThrow('2–30 秒');
  }
});

it('拒绝可解码但没有输入信号的样本', async () => {
  mockDecoder(10, 0);
  await expect(inspectVoiceSample(wav)).rejects.toThrow('有效声音');
});

it('MP3 支持直接以音频帧开头或带 ID3 标签', async () => {
  mockDecoder(12);
  const frame = new Uint8Array([0xff, 0xfb, 0x90, 0x64]);
  const tag = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 1, 0]);
  for (const parts of [[frame], [tag, frame]]) {
    await expect(inspectVoiceSample(new File(parts, '台词.MP3'))).resolves.toBe(12);
  }
});

it('拒绝空文件、超过 15 MB 的录音和伪装扩展名', async () => {
  await expect(inspectVoiceSample(new File([], '空.wav'))).rejects.toThrow('不能为空');
  await expect(inspectVoiceSample(new File([new Uint8Array(15_000_001)], '大.wav'))).rejects.toThrow('15 MB');
  await expect(inspectVoiceSample(new File([wav], '改名.m4a'))).rejects.toThrow('WAV 或 MP3');
  await expect(inspectVoiceSample(new File([wav], '改名.mp3'))).rejects.toThrow('文件内容与格式不符');
});
