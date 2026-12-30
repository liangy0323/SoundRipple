import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { WorkspaceAssetIssue, WorkspaceFile } from '@soundripple/shared';

const digest = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

/**
 * 仅隔离单个附件的索引、内容与访问异常。数据库或磁盘故障仍须中止加载。
 */
export const inspectAsset = (
  db: DatabaseSync,
  root: string,
  id: string,
  label: string
): WorkspaceFile | WorkspaceAssetIssue => {
  const row = db.prepare('SELECT path_key, media_type, content_hash, byte_size FROM assets WHERE id=?').get(id);
  if (!row || row.path_key !== row.content_hash || !/^[a-f0-9]{64}$/.test(String(row.path_key)))
    return { label, reason: 'invalid' };
  const key = String(row.path_key);
  const path = join(root, 'assets', key);
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size !== row.byte_size) return { label, key, reason: 'damaged' };
    const data = readFileSync(path);
    if (digest(data) !== key) return { label, key, reason: 'damaged' };
    return { type: String(row.media_type), bytes: Uint8Array.from(data).buffer };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { label, key, reason: 'missing' };
    if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return { label, key, reason: 'unreadable' };
    throw error;
  }
};

/**
 * 音色回放等独立读取只返回校验通过的原始文件。
 */
export const readAsset = (db: DatabaseSync, root: string, id: string): WorkspaceFile => {
  const file = inspectAsset(db, root, id, '音色文件');
  if ('reason' in file) throw new Error('文件校验失败');
  return file;
};

/**
 * 文件先落到同一工作区，再在业务事务内登记。相同内容共享副本。
 */
export const stageAsset = (root: string, file: WorkspaceFile): ((db: DatabaseSync) => string) => {
  if (
    !(file.bytes instanceof ArrayBuffer) ||
    !file.bytes.byteLength ||
    typeof file.type !== 'string' ||
    file.type.length > 128
  )
    throw new Error('文件内容无效');
  const data = new Uint8Array(file.bytes);
  const hash = digest(data);
  const path = join(root, 'assets', hash);
  if (existsSync(path)) {
    if (digest(readFileSync(path)) !== hash) throw new Error('已有文件校验失败');
  } else {
    mkdirSync(join(root, 'assets'), { recursive: true });
    mkdirSync(join(root, 'staging'), { recursive: true });
    const temp = join(root, 'staging', randomUUID() + '.part');
    try {
      writeFileSync(temp, data, { flag: 'wx', flush: true });
      renameSync(temp, path);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return (db) => {
    db.prepare(
      'INSERT INTO assets(id,path_key,media_type,byte_size,content_hash,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(path_key) DO NOTHING'
    ).run(hash, hash, file.type, data.length, hash, Date.now());
    return hash;
  };
};
