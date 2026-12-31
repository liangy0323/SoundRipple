import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { readWave, waveHeader } from './wave';

export { exportWave } from './export';
export { alignSegment, formatLrc } from './subtitles';

/** 从录音本身取得 PCM 时长，保留亚毫秒精度用于拼接。 */
export const waveDuration = (audio: Uint8Array): number => {
  const bytes = Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  const wave = readWave(bytes.length, (offset, size) => bytes.subarray(offset, offset + size));
  return (wave.length * 1000) / wave.format.readUInt32LE(8);
};

// 工作区线程中只留头部与文件身份。下次拖动进度条不重复扫描整集，换盘、替换文件和原位修改均须重验。
const checked = new Map<string, ReturnType<typeof readWave> & { stamp: string }>();
const invalid = () => new Error('RECORDING_MEDIA');

const stamp = (path: string, size: number): string => {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isFile() || stat.size !== BigInt(size)) throw invalid();
  return [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':');
};

// 旧成片只需读取分段头部，无须重新扫描整本书的所有 PCM 数据。
// 原始片段丢失时整集仍可播放，按已登记字节数近似换算相对时长。
export const recordingLength = (root: string, id: string, size: number): number => {
  const fallback = Math.max(1, size - 44) / 96;
  if (!/^[0-9a-f]{64}$/.test(id)) return fallback;
  const path = join(root, 'assets', id);
  try {
    if (!lstatSync(join(root, 'assets')).isDirectory()) return fallback;
    const cached = checked.get(path);
    if (cached && cached.stamp === stamp(path, size)) return (cached.length * 1000) / cached.format.readUInt32LE(8);
    stamp(path, size);
    const fd = openSync(path, 'r');
    try {
      const wave = readHeader(fd, size);
      return (wave.length * 1000) / wave.format.readUInt32LE(8);
    } finally {
      closeSync(fd);
    }
  } catch {
    return fallback;
  }
};

const readHeader = (fd: number, size: number) =>
  readWave(size, (offset, length) => {
    const block = Buffer.allocUnsafe(length);
    if (readSync(fd, block, 0, length, offset) !== length) throw invalid();
    return block;
  });

const inspect = (path: string, id: string, size: number) => {
  const before = stamp(path, size);
  const hit = checked.get(path);
  if (hit?.stamp === before) return hit;

  const fd = openSync(path, 'r');
  try {
    const wave = readHeader(fd, size);
    const hash = createHash('sha256');
    const block = Buffer.allocUnsafe(Math.min(512 * 1024, size));
    for (let offset = 0; offset < size; ) {
      const count = readSync(fd, block, 0, Math.min(block.length, size - offset), offset);
      if (!count) throw invalid();
      hash.update(block.subarray(0, count));
      offset += count;
    }
    if (hash.digest('hex') !== id || stamp(path, size) !== before) throw invalid();
    if (checked.size >= 1024) checked.clear();
    const result = { stamp: before, ...wave };
    checked.set(path, result);
    return result;
  } finally {
    closeSync(fd);
  }
};

const recording = (db: DatabaseSync, root: string, id: string) => {
  if (!/^[0-9a-f]{64}$/.test(id) || !lstatSync(join(root, 'assets')).isDirectory()) throw invalid();
  const row = db
    .prepare("SELECT byte_size FROM assets WHERE id=? AND path_key=id AND content_hash=id AND media_type='audio/wav'")
    .get(id);
  if (!row) throw invalid();
  const path = join(root, 'assets', id);
  const size = Number(row.byte_size);
  return { path, size, ...inspect(path, id, size) };
};

/**
 * 仅限工作区线程调用。只认可已登记、内容摘要匹配且可解码的 PCM 文件。
 * 文件损坏或暂时不可读时禁止复用，不能用旧的任务完成状态兜底。
 */
export const validRecording = (db: DatabaseSync, root: string, assetId: string): boolean => {
  try {
    recording(db, root, assetId);
    return true;
  } catch {
    return false;
  }
};

const temporaryPath = (root: string) => {
  for (const folder of ['assets', 'staging']) {
    const path = join(root, folder);
    mkdirSync(path, { recursive: true });
    if (!lstatSync(path).isDirectory()) throw invalid();
  }
  return join(root, 'staging', randomUUID() + '.part');
};

/**
 * 恢复文件落盘、数据库尚未登记时的中断。只按尝试保存的内容摘要和原始长度复核受管文件。
 * 调用方在事务外核验，事务内将资产登记和本段完成一起提交。文件缺失或已变更时不得认领。
 */
export const recoverRecording = (
  root: string,
  id: string,
  size: number
): { durationMs: number; publish: (db: DatabaseSync) => string } => {
  if (!/^[0-9a-f]{64}$/.test(id) || !Number.isSafeInteger(size) || !lstatSync(join(root, 'assets')).isDirectory())
    throw invalid();
  const path = join(root, 'assets', id);
  const { durationMs, stamp: verified } = inspect(path, id, size);
  return {
    durationMs,
    publish: (db: DatabaseSync): string => {
      if (stamp(path, size) !== verified) throw invalid();
      db.prepare(
        "INSERT INTO assets(id,path_key,media_type,byte_size,content_hash,created_at) VALUES(?,?,'audio/wav',?,?,?) ON CONFLICT(path_key) DO NOTHING"
      ).run(id, id, size, id, Date.now());
      recording(db, root, id);
      return id;
    },
  };
};

// 录音和成片共用内容寻址路径。已有同一摘要的副本时直接复核，损坏时先验证新文件再替换。
const finish = (root: string, temp: string, id: string, size: number) => {
  const path = join(root, 'assets', id);
  const old = lstatSync(path, { throwIfNoEntry: false });
  if (old) {
    if (!old.isFile()) throw invalid();
    try {
      return recoverRecording(root, id, size);
    } catch {
      inspect(temp, id, size);
    }
  }
  renameSync(temp, path);
  return recoverRecording(root, id, size);
};

/**
 * 校验单次下载，原样保留含元数据的录音。发布前失败不登记资产，调用方保留下载回执。
 */
export const stageRecording = (root: string, audio: Uint8Array): ReturnType<typeof finish> => {
  const data = Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  readWave(data.length, (offset, length) => data.subarray(offset, offset + length));
  const id = createHash('sha256').update(data).digest('hex');
  const temp = temporaryPath(root);
  try {
    writeFileSync(temp, data, { flag: 'wx', flush: true });
    return finish(root, temp, id, data.length);
  } finally {
    rmSync(temp, { force: true });
  }
};

/**
 * 按剧本顺序逐段传输完整采样帧。重复台词仍写入对应位置，保留原始停顿，不做淡化或重采样。
 * 任一段损坏、格式不一致或任务停止时清理临时文件，已登记的录音仍可用于重试。
 */
export const mergeRecordings = async (
  db: DatabaseSync,
  root: string,
  assetIds: string[],
  signal: AbortSignal
): Promise<ReturnType<typeof finish>> => {
  signal.throwIfAborted();
  const parts = assetIds.map((id) => recording(db, root, id));
  if (!parts.length || parts.some((part) => !part.format.equals(parts[0].format))) throw invalid();
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const header = waveHeader(parts[0].format, length);
  const hash = createHash('sha256');
  const temp = temporaryPath(root);
  try {
    async function* frames() {
      hash.update(header);
      yield header;
      for (const part of parts) {
        signal.throwIfAborted();
        const { path, start, length } = part;
        const stream = createReadStream(path, { start, end: start + length - 1, signal });
        let written = 0;
        for await (const block of stream) {
          written += block.length;
          hash.update(block);
          yield block;
        }
        if (written !== length || stamp(path, part.size) !== part.stamp) throw invalid();
      }
      if (length % 2) {
        const pad = Buffer.alloc(1);
        hash.update(pad);
        yield pad;
      }
    }
    await pipeline(frames(), createWriteStream(temp, { flags: 'wx', flush: true }), { signal });
    signal.throwIfAborted();
    return finish(root, temp, hash.digest('hex'), header.length + length + (length % 2));
  } finally {
    rmSync(temp, { force: true });
  }
};
