import type { ArkVoice } from '@soundripple/shared';
import { statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CloneStorageCommand } from '@/types';
import { StudioQueue } from '@/modules/studio-tasks/scheduler';
import { parentPort, workerData } from 'node:worker_threads';
import {
  cloneStorage,
  isSampleCatalog,
  isWorkspaceCommand,
  openDatabase,
  readWorkspace,
  saveWorkspace,
  seedSamples,
} from '@/infrastructure/database';

const { root, development } = workerData as { root: string; development: boolean };
// 已登记的盘符不可用时，严禁隐式创建空库。重新检查附件时也要核对同一工作区。
const verifyLocation = (existing: boolean): void => {
  if (existing && !statSync(join(root, 'soundripple.sqlite')).size) throw new Error('工作区不可用');
  if (workerData.identity && readFileSync(join(root, '.soundripple-id'), 'utf8') !== workerData.identity)
    throw new Error('工作区标识不匹配');
};

verifyLocation(workerData.existing);
const db = openDatabase(root, workerData.existing);
let verifying = !!workerData.verifyAssets;
if (verifying) {
  for (const row of db.prepare('SELECT path_key,content_hash,byte_size FROM assets').iterate()) {
    const key = String(row.path_key);
    if (
      !/^[a-f0-9]{64}$/.test(key) ||
      row.content_hash !== key ||
      statSync(join(root, 'assets', key)).size !== row.byte_size
    )
      throw new Error('迁移后的受管文件不完整');
  }
}
const unavailable = new Set<string>();
const queue = new StudioQueue(db, (snapshot) => parentPort?.postMessage({ snapshot }));

// 单线程顺序执行，窗口线程不参与磁盘访问。错误只返回类别，避免泄露文件路径和正文。
parentPort?.on(
  'message',
  (request: {
    key: number;
    kind: 'load' | 'save' | 'close' | 'tasks' | 'clone';
    data: unknown;
    speaker?: ArkVoice;
    scope?: string;
  }) => {
    const { key, kind, data } = request;
    if (kind === 'close') {
      queue.close();
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.close();
      parentPort?.close();
      return;
    }
    try {
      if (kind === 'clone') {
        parentPort?.postMessage({ key, result: cloneStorage(db, root, data as CloneStorageCommand) });
      } else if (kind === 'tasks') {
        const { action, input } = data as { action: string; input: unknown };
        parentPort?.postMessage({ key, result: queue.request(action, input) });
      } else if (kind === 'load') {
        verifyLocation(true);
        let retry: string | undefined;
        if (data && typeof data === 'object' && 'retry' in data) {
          if (verifying || typeof data.retry !== 'string' || !data.retry.trim() || data.retry.length > 128)
            throw new Error('作品标识无效');
          retry = data.retry;
        } else if (development && data !== undefined) {
          if (!isSampleCatalog(data)) throw new Error('音色目录格式无效');
          seedSamples(db, data);
        }
        const result = readWorkspace(db, root, retry);
        // 迁移候选库必须完整通过首次试读。已激活的原库允许隔离异常作品并重新检查。
        if (verifying && result.unavailable?.length) throw new Error('迁移后的受管文件校验失败');
        verifying = false;
        if (!retry) unavailable.clear();
        for (const item of result.unavailable ?? []) unavailable.add(item.id);
        if (retry && result.dramas.length) unavailable.delete(retry);
        parentPort?.postMessage({ key, result });
      } else if (kind === 'save') {
        if (!isWorkspaceCommand(data)) throw new Error('无效的工作区操作');
        if (data.id && unavailable.has(data.id)) throw new Error('请先恢复作品附件');
        parentPort?.postMessage({
          key,
          result: saveWorkspace(db, root, data, development, request.speaker, request.scope),
        });
        if (data.kind === 'archive') queue.sync();
      }
    } catch {
      parentPort?.postMessage({ key, failed: true });
    }
  }
);
