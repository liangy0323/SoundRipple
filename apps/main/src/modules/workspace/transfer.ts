import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, statfs, writeFile } from 'node:fs/promises';
import { join, relative, isAbsolute, sep, parse, basename } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { StorageProgress } from '@soundripple/shared';
import type { StorageSource, StorageEntry, StorageTransfer } from '@/types';
import { SettingsError } from '../settings/validation';
import { verifyWorkspace } from '../settings/maintenance';

const media = ['projects', 'voices', 'imports', 'exports', 'cache'];
export const databaseName = 'soundripple.sqlite';

const nested = (parent: string, child: string): boolean => {
  const part = relative(parent.toLowerCase(), child.toLowerCase());
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep);
};

/**
 * 仅接受空目录。直接选盘时创建专用目录，保留旧副本时恢复默认使用新的同级目录。
 */
export const destination = async (
  selected: string,
  source: StorageSource | undefined,
  fallback: boolean,
  development: boolean
): Promise<string> => {
  if (!isAbsolute(selected)) throw new SettingsError('请选择本机可写文件夹。');
  let target =
    parse(selected).root === selected ? join(selected, development ? 'SoundRipple-dev' : 'SoundRipple') : selected;
  if (fallback && source?.root === selected && source.identity) return selected;
  const occupied = async (dir: string): Promise<boolean> => {
    const info = await lstat(dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!info) return false;
    if (!info.isDirectory()) throw new SettingsError('目标必须是普通文件夹，不能使用链接或同名文件。');
    return (await readdir(dir)).some((name) => name !== '.DS_Store' && name !== 'desktop.ini');
  };
  if (fallback) {
    for (let n = 2; (source && target === source.root) || (await occupied(target)); n++) target = selected + '-' + n;
  } else if (await occupied(target)) throw new SettingsError('请选择空文件夹，已有文件和备份不会被覆盖。');
  await verifyWorkspace(target);
  const root = await realpath(target);
  if (source) {
    for (const base of [source.directory, source.root]) {
      const old = await realpath(base);
      if (nested(old, root) || nested(root, old)) throw new SettingsError('新旧工作目录不能相同，也不能相互包含。');
    }
  }
  return root;
};

/**
 * 不跟随符号链接、联接或特殊文件。旧版媒体根可能由用户自行指定，绝不遍历它的其他子目录。
 */
const inventory = async (source: StorageSource): Promise<StorageEntry[]> => {
  if (source.identity && (await readFile(join(source.directory, '.soundripple-id'), 'utf8')) !== source.identity)
    throw new SettingsError('原工作盘与登记信息不一致，请重新连接后再试。');
  const entries: StorageEntry[] = [];
  const visit = async (path: string, key: string): Promise<void> => {
    const info = await lstat(path);
    if (!info.isDirectory() && !info.isFile()) throw new SettingsError('工作目录含链接或特殊文件，请检查后重试。');
    entries.push({
      path,
      key,
      directory: info.isDirectory(),
      size: info.isDirectory() ? 0 : info.size,
      modified: info.mtimeMs,
    });
    if (info.isDirectory()) {
      for (const name of (await readdir(path)).sort()) await visit(join(path, name), join(key, name));
    }
  };
  await visit(source.directory, 'workspace');
  const names = await readdir(source.root);
  for (const name of media) {
    if (!names.includes(name)) continue;
    const folder = join(source.root, name);
    if (!(await lstat(folder)).isDirectory()) throw new SettingsError('媒体子目录不是普通文件夹。');
    await visit(folder, name);
  }
  if (
    !entries.some((item) => item.key === join('workspace', databaseName) && item.size > 0) ||
    entries.some((item) => item.key === join('workspace', databaseName + '-wal') && item.size)
  ) {
    throw new SettingsError('作品库未安全关闭，请稍后重试。');
  }
  return entries;
};

const digest = async (path: string, advance: (size: number) => void, target?: string): Promise<string> => {
  const hash = createHash('sha256');
  const input = createReadStream(path, { highWaterMark: 1024 * 1024 });
  const consume = (chunk: Buffer): void => {
    hash.update(chunk);
    advance(chunk.length);
  };
  if (target) {
    input.on('data', (chunk) => consume(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    await pipeline(input, createWriteStream(target, { flags: 'wx', flush: true }));
  } else {
    for await (const chunk of input) consume(chunk);
  }
  return hash.digest('hex');
};

/**
 * 由工作区控制器串行调用。跨盘只复制，在新盘完成复核后才发布子目录。
 */
export const transfer = async (
  source: StorageSource | undefined,
  root: string,
  notify: (value: StorageProgress) => void
): Promise<StorageTransfer> => {
  const entries = source ? await inventory(source) : [];
  const total = entries.reduce((sum, item) => sum + item.size, 0);
  const disk = await statfs(root, { bigint: true });
  if (disk.bavail * disk.bsize < BigInt(total) + 16n * 1024n * 1024n)
    throw new SettingsError('目标磁盘可用空间不足，请释放空间或选择其他磁盘。');
  const identity = randomUUID();
  const stage = join(root, '.soundripple-' + identity);
  await mkdir(stage);
  const published = new Map<string, bigint>();
  const hashes = new Map<string, string>();
  const progress = (stage: StorageProgress['stage']) => {
    let bytes = 0;
    let last = 0;
    return (size: number): void => {
      bytes += size;
      if (Date.now() - last < 100 && bytes < total) return;
      last = Date.now();
      notify({ stage, bytes, total });
    };
  };
  const undo = async (): Promise<void> => {
    for (const [name, inode] of published) {
      const item = join(root, name);
      if ((await lstat(item, { bigint: true })).ino === inode) await rename(item, join(stage, name));
    }
    await rm(stage, { recursive: true, force: true });
  };
  try {
    const copying = progress('copy');
    for (const item of entries) {
      const target = join(stage, item.key);
      if (item.directory) await mkdir(target);
      else hashes.set(item.key, await digest(item.path, copying, target));
    }
    const checking = progress('verify');
    for (const [key, hash] of hashes) {
      if (
        (key.startsWith('workspace' + sep + 'assets' + sep) &&
          /^[a-f0-9]{64}$/.test(basename(key)) &&
          basename(key) !== hash) ||
        (await digest(join(stage, key), checking)) !== hash
      )
        throw new SettingsError('副本校验失败，已保留原工作目录。');
    }
    if (source && JSON.stringify(entries) !== JSON.stringify(await inventory(source)))
      throw new SettingsError('迁移期间源文件发生了变化，请重试。');
    if (!source) await mkdir(join(stage, 'workspace'));
    await writeFile(join(stage, 'workspace', '.soundripple-id'), identity, { flush: true });
    for (const name of await readdir(stage)) {
      if ((await readdir(root)).includes(name)) throw new SettingsError('目标目录已被使用，请重新选择。');
      const inode = (await lstat(join(stage, name), { bigint: true })).ino;
      await rename(join(stage, name), join(root, name));
      published.set(name, inode);
    }
    return {
      identity,
      total,
      rollback: undo,
      finish: async () => {
        await rmdir(stage);
      },
      /**
       * 只回收已核对、完整迁移的原子目录，永远不回收用户选择的根目录。
       */
      recycle: async (trash: (path: string) => Promise<void>): Promise<void> => {
        if (!source) return;
        const changed = new SettingsError('工作目录已变化，已停止清理，请手动核对。');
        const checkDestination = async (): Promise<void> => {
          if (
            (await readFile(join(root, 'workspace', '.soundripple-id'), 'utf8')) !== identity ||
            !(await lstat(join(root, 'workspace', databaseName))).size
          )
            throw changed;
        };
        await checkDestination();
        if (JSON.stringify(entries) !== JSON.stringify(await inventory(source))) throw changed;
        const checking = progress('cleanup');
        for (const item of entries) {
          if (!item.directory && (await digest(item.path, checking)) !== hashes.get(item.key)) throw changed;
        }
        if (JSON.stringify(entries) !== JSON.stringify(await inventory(source))) throw changed;
        for (const item of entries) {
          if (item.directory && !item.key.includes(sep) && (item.key === 'workspace' || source.ownedMedia)) {
            await checkDestination();
            await trash(item.path);
          }
        }
      },
    };
  } catch (error) {
    await undo().catch(() => undefined);
    throw error;
  }
};
