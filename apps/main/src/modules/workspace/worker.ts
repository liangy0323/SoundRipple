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
// 已登记的盘符不可用时，严禁隐式创建空库。
if (workerData.existing && !statSync(join(root, 'soundripple.sqlite')).size) throw new Error('工作区不可用');
if (workerData.identity && readFileSync(join(root, '.soundripple-id'), 'utf8') !== workerData.identity)
  throw new Error('工作区标识不匹配');
const db = openDatabase(root, workerData.existing);
if (workerData.verifyAssets) {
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
        if (development && data !== undefined) {
          if (!isSampleCatalog(data)) throw new Error('音色目录格式无效');
          seedSamples(db, data);
        }
        parentPort?.postMessage({ key, result: readWorkspace(db, root) });
      } else if (kind === 'save') {
        if (!isWorkspaceCommand(data)) throw new Error('无效的工作区操作');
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
