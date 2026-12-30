/**
 * 校验云端 WAV 和本地成片共用的 PCM 容器。按偏移读取块头，跳过 LIST 等元数据及其对齐字节，
 * 只有一个完整 data 块且每帧完整才接受。帧数决定本地播放时长，不能用请求计费用量代替。
 */
export const readWave = (
  size: number,
  read: (offset: number, length: number) => Buffer
): { format: Buffer; start: number; length: number; durationMs: number } => {
  const invalid = () => new Error('RECORDING_MEDIA');
  if (size < 44 || size > 0xffffffff + 8) throw invalid();
  const header = read(0, 12);
  if (
    header.toString('latin1', 0, 4) !== 'RIFF' ||
    header.readUInt32LE(4) + 8 !== size ||
    header.toString('latin1', 8) !== 'WAVE'
  )
    throw invalid();
  let format: Buffer | undefined;
  let start = 0;
  let length = 0;
  let chunks = 0;
  for (let offset = 12; offset < size; ) {
    if (offset + 8 > size || ++chunks > 1024) throw invalid();
    const chunk = read(offset, 8);
    const tag = chunk.toString('latin1', 0, 4);
    const bytes = chunk.readUInt32LE(4);
    const next = offset + 8 + bytes + (bytes % 2);
    if (next > size) throw invalid();
    if (tag === 'fmt ') {
      if (format || (bytes !== 16 && bytes !== 18)) throw invalid();
      const fields = read(offset + 8, bytes);
      const channels = fields.readUInt16LE(2);
      const rate = fields.readUInt32LE(4);
      const block = fields.readUInt16LE(12);
      const bits = fields.readUInt16LE(14);
      if (
        fields.readUInt16LE(0) !== 1 ||
        (bytes === 18 && fields.readUInt16LE(16) !== 0) ||
        ![1, 2].includes(channels) ||
        ![16, 24, 32].includes(bits) ||
        rate < 8000 ||
        rate > 192000 ||
        block !== (channels * bits) / 8 ||
        fields.readUInt32LE(8) !== block * rate
      )
        throw invalid();
      format = Buffer.from(fields.subarray(0, 16));
    } else if (tag === 'data') {
      if (!format || start || !bytes || bytes % format.readUInt16LE(12)) throw invalid();
      start = offset + 8;
      length = bytes;
    }
    offset = next;
  }
  if (!format || !start) throw invalid();
  return { format, start, length, durationMs: Math.max(1, Math.round((length * 1000) / format.readUInt32LE(8))) };
};

/**
 * 按总 PCM 字节数重建单一的 RIFF 头。拒绝 32 位块长度溢出，避免输出播放器会截短的成片。
 */
export const waveHeader = (format: Buffer, length: number): Buffer => {
  const size = 36 + length + (length % 2);
  if (size > 0xffffffff) throw new Error('RECORDING_MEDIA');
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(size, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  format.copy(header, 20);
  header.write('data', 36);
  header.writeUInt32LE(length, 40);
  return header;
};
