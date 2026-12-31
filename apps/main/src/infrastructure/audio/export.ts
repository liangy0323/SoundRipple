import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  fsync,
  linkSync,
  lstatSync,
  openSync,
  read,
  realpathSync,
  unlinkSync,
  write,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';

const readBlock = promisify(read);
const writeBlock = promisify(write);
const flush = promisify(fsync);
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code ?? '';

// 目录和文件均按身份复核，清理时仅删除自己创建的文件，绝不递归删除目录。
const identity = (path: string, directory = false): string => {
  const info = lstatSync(path, { bigint: true });
  if (directory ? !info.isDirectory() : !info.isFile()) throw new Error('EXPORT_ACCESS');
  return info.dev + ':' + info.ino;
};

const matches = (path: string, fd: number): boolean => {
  const info = fstatSync(fd, { bigint: true });
  return info.isFile() && identity(path) === info.dev + ':' + info.ino;
};

const openSource = (source: string, bytes: number): number => {
  let fd: number | undefined;
  try {
    const info = lstatSync(source);
    if (!info.isFile() || info.size !== bytes || bytes < 44) throw new Error();
    fd = openSync(source, 'r');
    if (!matches(source, fd)) throw new Error();
    return fd;
  } catch {
    if (fd !== undefined) closeSync(fd);
    throw new Error('EXPORT_SOURCE');
  }
};

const failure = (error: unknown): Error => {
  if (error instanceof Error && /^EXPORT_(ACCESS|SOURCE|EXISTS|CANCELLED)$/.test(error.message)) return error;
  const code = codeOf(error);
  if (['EEXIST', 'EISDIR'].includes(code)) return new Error('EXPORT_EXISTS');
  if (['ENOSPC', 'EDQUOT', 'EFBIG'].includes(code)) return new Error('EXPORT_SPACE');
  if (['EACCES', 'EPERM', 'EROFS', 'ENOENT', 'ENOTDIR', 'ENAMETOOLONG'].includes(code))
    return new Error('EXPORT_ACCESS');
  return new Error('EXPORT_FAILED');
};

/**
 * 工作区线程按已发布成片的长度与摘要导出。目标由主进程选定，父目录必须是真实路径。
 * 分块写盘、刷新后从同一文件句柄回读校验。最后一次取消检查和无覆盖发布之间不让出事件循环。
 * 百分比仅上报到 99，调用方登记交付成功后再置满。错误只返回业务码，避免泄露本地路径。
 */
export const exportWave = async (input: {
  lrc?: string;
  source: string;
  target: string;
  assetId: string;
  bytes: number;
  signal: AbortSignal;
  progress: (percent: number) => void;
}): Promise<void> => {
  const { source, target, assetId, bytes, signal, progress } = input;
  const folder = dirname(target);
  const lyrics = input.lrc === undefined ? undefined : target.replace(/\.wav$/i, '.lrc');
  if (lyrics === target) throw new Error('EXPORT_ACCESS');
  const stage = join(folder, '.soundripple-' + randomUUID() + '.part');
  const check = (): void => {
    if (signal.aborted) throw new Error('EXPORT_CANCELLED');
  };
  let last = 0;
  const report = (percent: number): void => {
    if (Math.floor(percent) > last) {
      last = Math.floor(percent);
      progress(last);
    }
    check();
  };

  try {
    check();
    const parent = identity(folder, true);
    const guard = (): void => {
      check();
      if (relative(folder, realpathSync.native(folder)) || identity(folder, true) !== parent)
        throw new Error('EXPORT_ACCESS');
    };
    guard();
    if (lstatSync(target, { throwIfNoEntry: false }) || (lyrics && lstatSync(lyrics, { throwIfNoEntry: false })))
      throw new Error('EXPORT_EXISTS');

    const buffer = Buffer.allocUnsafe(512 * 1024);
    const copy = async (from: number, to: number, start: number, end: number): Promise<void> => {
      for (let offset = 0; offset < bytes; ) {
        check();
        const { bytesRead } = await readBlock(from, buffer, 0, Math.min(buffer.length, bytes - offset), offset);
        if (!bytesRead) throw new Error('EXPORT_SOURCE');
        for (let written = 0; written < bytesRead; ) {
          check();
          const { bytesWritten } = await writeBlock(to, buffer, written, bytesRead - written, offset + written);
          if (!bytesWritten) throw new Error('EXPORT_FAILED');
          written += bytesWritten;
        }
        offset += bytesRead;
        report(start + (offset / bytes) * (end - start) * 0.7);
      }
      await flush(to);
      const stamp = fstatSync(to, { bigint: true });
      const hash = createHash('sha256');
      for (let offset = 0; offset < bytes; ) {
        check();
        const { bytesRead } = await readBlock(to, buffer, 0, Math.min(buffer.length, bytes - offset), offset);
        if (!bytesRead) throw new Error('EXPORT_FAILED');
        hash.update(buffer.subarray(0, bytesRead));
        offset += bytesRead;
        report(start + (0.7 + (offset / bytes) * 0.3) * (end - start));
      }
      const final = fstatSync(to, { bigint: true });
      if (stamp.mtimeNs !== final.mtimeNs || final.size !== BigInt(bytes)) throw new Error('EXPORT_FAILED');
      if (hash.digest('hex') !== assetId) throw new Error('EXPORT_SOURCE');
    };

    const release = (path: string, fd: number, remove: boolean): void => {
      try {
        if (remove && identity(folder, true) === parent && matches(path, fd)) unlinkSync(path);
      } catch {
        // 目录被移走或文件被替换时不追踪旧路径，保留实际的发布结果。
      } finally {
        closeSync(fd);
      }
    };

    // 先验完大文件，再独占写入小文件。任一步失败或取消只回收本任务创建的文件。
    let subtitle: number | undefined;
    let delivered = false;
    const staged = openSync(stage, 'wx+', 0o600);
    try {
      const original = openSource(source, bytes);
      try {
        await copy(original, staged, 0, 95);
      } finally {
        closeSync(original);
      }
      guard();
      if (lyrics && input.lrc !== undefined) {
        subtitle = openSync(lyrics, 'wx+', 0o600);
        const data = Buffer.from(input.lrc, 'utf8');
        const { bytesWritten } = await writeBlock(subtitle, data, 0, data.length, 0);
        if (bytesWritten !== data.length) throw new Error('EXPORT_FAILED');
        await flush(subtitle);
        const verify = Buffer.alloc(data.length);
        await readBlock(subtitle, verify, 0, data.length, 0);
        if (!verify.equals(data)) throw new Error('EXPORT_FAILED');
        guard();
        if (!matches(lyrics, subtitle)) throw new Error('EXPORT_ACCESS');
      }
      if (!matches(stage, staged)) throw new Error('EXPORT_ACCESS');
      try {
        linkSync(stage, target);
        delivered = true;
        return;
      } catch (error) {
        if (!['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EXDEV', 'EINVAL', 'UNKNOWN'].includes(codeOf(error)))
          throw error;
      }

      // 部分移动介质不支持硬链接。独占新建目标并再次回读，取消时只清理当前句柄对应的文件。
      guard();
      const output = openSync(target, 'wx+', 0o600);
      let published = false;
      try {
        await copy(staged, output, 95, 99);
        guard();
        if (!matches(target, output)) throw new Error('EXPORT_ACCESS');
        if (lyrics && subtitle !== undefined && !matches(lyrics, subtitle)) throw new Error('EXPORT_ACCESS');
        published = true;
        delivered = true;
      } finally {
        release(target, output, !published);
      }
    } finally {
      try {
        if (lyrics && subtitle !== undefined) release(lyrics, subtitle, !delivered);
      } finally {
        release(stage, staged, true);
      }
    }
  } catch (error) {
    throw failure(error);
  }
};
