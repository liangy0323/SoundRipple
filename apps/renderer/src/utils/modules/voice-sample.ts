// 音色注册与直接参考共用 Seed Audio 1.5 的单段限制，见 docs/seed-audio-1-5.md §4。
const maxBytes = 15_000_000;

const isMp3 = (bytes: Uint8Array): boolean => {
  // 跳过 ID3v2 标签，检查首个 MPEG Layer III 帧，避免把其他容器改名后当成 MP3。
  let start = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size = bytes.subarray(6, 10).reduce((total, byte) => total * 128 + byte, 0);
    start = 10 + size;
    if (bytes[3] === 4 && bytes[5] & 0x10) start += 10;
  }
  return bytes[start] === 0xff && (bytes[start + 1] & 0xe6) === 0xe2 && (bytes[start + 1] & 0x18) !== 0x08;
};

/**
 * 本地预检只核对可测的格式、体积和解码时长。说话人数和授权仍由用户确认。
 */
export const inspectVoiceSample = async (file: File): Promise<number> => {
  if (!/\.(wav|mp3)$/i.test(file.name)) throw new Error('请选择 WAV 或 MP3 录音。');
  if (!file.size || file.size > maxBytes) throw new Error('录音不能为空，且不能超过 15 MB。');

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const header = new TextDecoder().decode(bytes.subarray(0, 12));
  const wav = header.startsWith('RIFF') && header.endsWith('WAVE');
  if (/\.wav$/i.test(file.name) ? !wav : !isMp3(bytes)) {
    throw new Error('文件内容与格式不符，请重新导出 WAV 或 MP3。');
  }

  let decoded: AudioBuffer;
  try {
    decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buffer);
  } catch {
    throw new Error('无法解码录音，请检查文件是否完整。');
  }
  if (!Number.isFinite(decoded.duration) || decoded.duration < 2 || decoded.duration > 30) {
    throw new Error('请选择时长为 2–30 秒的录音。');
  }
  let audible = 0;
  for (let i = 0; i < decoded.numberOfChannels; i++) {
    const data = decoded.getChannelData(i);
    for (const value of data) {
      if (Math.abs(value) > 0.003 && ++audible > 0.02 * decoded.sampleRate) return decoded.duration;
    }
  }
  throw new Error('未检测到有效声音，请检查输入或更换录音。');
};
