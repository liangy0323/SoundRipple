import type {
  ArkVoice,
  ManuscriptQuestion,
  ProductionTarget,
  RecordingDiagnostic,
  ReviewQuestion,
} from '@soundripple/shared';
import { RecordingFailure } from '../production/failure';
import { previewProduction } from './preview';
import { statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  CloneStorageCommand,
  DirectorReport,
  DirectorResult,
  DirectorRunner,
  RecordingProvider,
  RecordingResult,
  WorkspaceRequest,
} from '@/types';
import { StudioQueue } from '@/modules/studio-tasks/scheduler';
import { parentPort, workerData } from 'node:worker_threads';
import {
  cloneStorage,
  deliveredPath,
  exportTitle,
  findMaster,
  invalidBindings,
  isSampleCatalog,
  isWorkspaceCommand,
  openDatabase,
  readWorkspace,
  readReviewInput,
  readManuscriptInput,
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
// 编导通道只在主进程和工作区之间传递，窗口订阅仅收到任务摘要。
let sequence = 0;
let pending:
  | { token: number; report: DirectorReport; finish: (result?: DirectorResult, error?: string) => void }
  | undefined;
const analyze: DirectorRunner = (input, scope, signal, report) =>
  new Promise((resolve, reject) => {
    const token = ++sequence;
    const abort = () => {
      parentPort?.postMessage({ cancelDirector: token });
      finish(undefined, 'DIRECTOR_INTERRUPTED');
    };
    const finish = (result?: DirectorResult, error?: string) => {
      signal.removeEventListener('abort', abort);
      pending = undefined;
      if (result) resolve(result);
      else reject(new Error(error ?? 'DIRECTOR_INTERRUPTED'));
    };
    pending = { token, finish, report };
    signal.addEventListener('abort', abort, { once: true });
    parentPort?.postMessage({ director: { token, input, scope } });
  });
const requests = new Map<
  number,
  (result?: RecordingResult, error?: string, diagnostic?: RecordingDiagnostic) => void
>();
const record: RecordingProvider = (input, signal) =>
  new Promise((resolve, reject) => {
    const token = ++sequence;
    const abort = () => {
      parentPort?.postMessage({ cancelRecording: token });
      finish(undefined, 'RECORDING_INTERRUPTED');
    };
    const finish = (result?: RecordingResult, error?: string, diagnostic?: RecordingDiagnostic) => {
      requests.delete(token);
      signal.removeEventListener('abort', abort);
      if (result) resolve(result);
      else if (diagnostic && error) reject(new RecordingFailure(error, diagnostic));
      else reject(new Error(error ?? 'RECEIPT_UNKNOWN'));
    };
    requests.set(token, finish);
    signal.addEventListener('abort', abort, { once: true });
    parentPort?.postMessage({ recording: { token, input } });
  });
const queue = new StudioQueue(db, (snapshot) => parentPort?.postMessage({ snapshot }), undefined, analyze, {
  root,
  record,
});

// 单线程顺序执行，窗口线程不参与磁盘访问。错误只返回类别，避免泄露文件路径和正文。
parentPort?.on(
  'message',
  async (request: {
    key: number;
    kind: WorkspaceRequest | 'close' | 'director' | 'recording';
    activity?: Parameters<DirectorReport>[0];
    result?: DirectorResult | RecordingResult;
    diagnostic?: RecordingDiagnostic;
    error?: string;
    data: unknown;
    speaker?: ArkVoice;
    scope?: string;
    systemIds?: readonly string[];
  }) => {
    const { key, kind, data } = request;
    if (kind === 'director') {
      if (pending?.token !== key) return;
      if (!request.activity) return pending.finish(request.result as DirectorResult | undefined, request.error);
      try {
        pending.report(request.activity);
      } catch {
        // 活动通知不影响正在等待的两次付费请求，最终结果仍由队列按原流程校验并提交。
      }
      return;
    }
    if (kind === 'recording') {
      requests.get(key)?.(request.result as RecordingResult | undefined, request.error, request.diagnostic);
      return;
    }
    if (kind === 'close') {
      await queue.close();
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.close();
      parentPort?.close();
      return;
    }
    try {
      if (kind === 'bindings' && typeof data === 'string') {
        parentPort?.postMessage({ key, result: invalidBindings(db, data, request.scope) });
      } else if (kind === 'production') {
        const target = data as ProductionTarget;
        if (unavailable.has(target.id)) throw new Error('作品不可用');
        const result = previewProduction(db, target, request.scope ?? '', request.systemIds ?? [], root);
        parentPort?.postMessage({ key, result });
      } else if (kind === 'exportTitle' || kind === 'exportMaster' || kind === 'revealExport') {
        verifyLocation(true);
        if (kind === 'exportMaster') {
          const { masterId, target, withLrc } = data as { masterId: string; target: string; withLrc: boolean };
          parentPort?.postMessage({ key, result: queue.exportMaster(masterId, target, withLrc) });
        } else {
          const id = String(data);
          const result = kind === 'exportTitle' ? exportTitle(db, root, id) : deliveredPath(db, id);
          parentPort?.postMessage({ key, result });
        }
      } else if (kind === 'playback' && typeof data === 'string') {
        verifyLocation(true);
        const media = findMaster(db, root, data);
        if (!media) throw new Error('成片不可用');
        parentPort?.postMessage({ key, result: { path: media.path, size: media.size } });
      } else if (kind === 'manuscriptInput') {
        const question = data as ManuscriptQuestion;
        if (unavailable.has(question.id)) throw new Error('作品不可用');
        parentPort?.postMessage({ key, result: readManuscriptInput(db, question) });
      } else if (kind === 'reviewInput' || kind === 'contentInput') {
        const question = data as ReviewQuestion;
        if (unavailable.has(question.id)) throw new Error('作品不可用');
        parentPort?.postMessage({ key, result: readReviewInput(db, question, kind === 'contentInput') });
      } else if (kind === 'clone') {
        parentPort?.postMessage({ key, result: cloneStorage(db, root, data as CloneStorageCommand) });
      } else if (kind === 'tasks') {
        const { action, input } = data as { action: string; input: unknown };
        if (action === 'start') {
          verifyLocation(true);
          if (unavailable.has((input as { dramaId: string }).dramaId)) throw new Error('作品不可用');
        }
        parentPort?.postMessage({ key, result: queue.request(action, input, request.scope, request.systemIds) });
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
          result: saveWorkspace(db, root, data, development, request.speaker, request.scope, request.systemIds),
        });
        if (data.kind === 'archive') queue.sync();
      }
    } catch {
      parentPort?.postMessage({ key, failed: true });
    }
  }
);
