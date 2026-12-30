import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { WorkspaceFile } from '@soundripple/shared';

const digest = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

/**
 * 仅以摘要定位受管文件，读取时检查文件内容。
 */
export const readAsset = (db: DatabaseSync, root: string, id: string): WorkspaceFile => {
  const row = db.prepare('SELECT path_key, media_type, content_hash FROM assets WHERE id=?').get(id);
  if (!row || row.path_key !== row.content_hash || !/^[a-f0-9]{64}$/.test(String(row.path_key)))
    throw new Error('文件索引无效');
  const data = readFileSync(join(root, 'assets', String(row.path_key)));
  if (digest(data) !== row.content_hash) throw new Error('文件校验失败');
  return { type: String(row.media_type), bytes: Uint8Array.from(data).buffer };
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
