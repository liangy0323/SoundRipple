import type { TaskSnapshot, ArkVoice } from '@soundripple/shared';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { DIRECTOR_ERRORS } from '@/constants';
import { logDiagnostic } from '@/infrastructure/logging';
import { RecordingFailure } from '../production/failure';
import type { DirectorInput, DirectorRunner, RecordingInput, RecordingProvider, WorkspaceRequest } from '@/types';

/**
 * 每个应用实例共用一个工作区连接。工作线程意外退出时释放等待中的调用。
 */
export const createWorkspace = (
  root: string,
  development: boolean,
  notify: (snapshot: TaskSnapshot) => void,
  existing = false,
  identity = '',
  verifyAssets = false,
  direct?: DirectorRunner,
  record?: RecordingProvider
): {
  request: (
    kind: WorkspaceRequest,
    data: unknown,
    speaker?: ArkVoice,
    scope?: string,
    systemIds?: readonly string[]
  ) => Promise<unknown>;
  close: () => Promise<void>;
} => {
  let worker: Worker | undefined;
  let sequence = 0;
  let closing = false;
  let retryAvailable = true;
  let busy = false;
  const pending = new Map<number, (result?: unknown) => void>();
  let active: { token: number; controller: AbortController } | undefined;
  const recordings = new Map<number, AbortController>();
  const abortAll = () => {
    active?.controller.abort();
    for (const controller of recordings.values()) controller.abort();
    recordings.clear();
  };

  // 生成与取回文件可并行。只交回受保护的回执或文件，底层网络错误不进入作品库。
  const sendRecording = async (thread: Worker, job: { token: number; input: RecordingInput }) => {
    const { token, input } = job;
    const started = performance.now();
    const controller = new AbortController();
    recordings.set(token, controller);
    try {
      if (!record) throw new Error('RECORDING_CONFIG');
      const result = await record(input, controller.signal);
      if (!controller.signal.aborted) thread.postMessage({ kind: 'recording', key: token, result });
    } catch (error) {
      const fallback = input.action === 'generate' ? 'RECEIPT_UNKNOWN' : 'RECORDING_DOWNLOAD';
      const code =
        error instanceof Error && /^(RECORDING_[A-Z]+|VOICE_CHANGED|RECEIPT_UNKNOWN)$/.test(error.message)
          ? error.message
          : fallback;
      const diagnostic = error instanceof RecordingFailure ? error.diagnostic : undefined;
      logDiagnostic('recording', input.action + '-failed', {
        durationMs: performance.now() - started,
        meta: {
          taskId: input.taskId,
          segment: input.ordinal,
          reasonCode: code,
          state: diagnostic?.kind,
          statusCode: diagnostic?.statusCode,
          errorCode: diagnostic?.errorCode,
          requestId: diagnostic?.requestId,
        },
      });
      if (!controller.signal.aborted) thread.postMessage({ kind: 'recording', key: token, error: code, diagnostic });
    } finally {
      if (recordings.get(token) === controller) recordings.delete(token);
    }
  };

  const dispatch = async (thread: Worker, job: { token: number; input: DirectorInput; scope: string }) => {
    const { token, input, scope } = job;
    const started = performance.now();
    const controller = new AbortController();
    active = { token, controller };
    try {
      if (!direct) throw new Error('DIRECTOR_CONFIG');
      const result = await direct(input, scope, controller.signal, (activity) => {
        if (!controller.signal.aborted && active?.token === token)
          thread.postMessage({ kind: 'director', key: token, activity });
      });
      if (controller.signal.aborted) return;
      thread.postMessage({ kind: 'director', key: token, result });
      logDiagnostic('director', 'block-analyzed', {
        durationMs: performance.now() - started,
        meta: { requestId: String(token), count: result.lines.length },
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      const code =
        error instanceof Error && DIRECTOR_ERRORS.has(error.message) ? error.message : 'DIRECTOR_INTERRUPTED';
      logDiagnostic('director', 'block-failed', {
        durationMs: performance.now() - started,
        meta: { requestId: String(token), errorCode: code },
      });
      thread.postMessage({ kind: 'director', key: token, error: code });
    } finally {
      if (active?.controller === controller) active = undefined;
    }
  };

  const start = (): Worker => {
    const thread = new Worker(join(__dirname, 'worker.js'), {
      workerData: { root, development, existing, identity, verifyAssets },
    });
    thread.on('message', ({ key, result, snapshot, director, cancelDirector, recording, cancelRecording }) => {
      if (worker !== thread) return;
      if (recording) {
        if (!closing) void sendRecording(thread, recording);
        return;
      }
      if (cancelRecording) {
        recordings.get(cancelRecording)?.abort();
        return;
      }
      if (director) {
        if (!closing) void dispatch(thread, director);
        return;
      }
      if (cancelDirector) {
        if (active && active.token === cancelDirector) active.controller.abort();
        return;
      }
      if (snapshot) {
        busy = (snapshot as TaskSnapshot).tasks.some((task) => ['running', 'queued', 'stopping'].includes(task.status));
        notify(snapshot);
        return;
      }
      if (result !== undefined) {
        retryAvailable = true;
        existing = true;
        // 候选库已经完成首次验证。意外重启时按已登记的工作区打开。
        verifyAssets = false;
      }
      pending.get(key)?.(result);
      pending.delete(key);
    });
    const disconnect = (): void => {
      if (worker !== thread) return;
      abortAll();
      worker = undefined;
      for (const finish of pending.values()) finish();
      pending.clear();
      // 仅恢复队列，不重发结果未知的用户写请求。连续启动失败时等待显式重试。
      if (busy && !closing && retryAvailable) {
        retryAvailable = false;
        worker = start();
      }
    };
    thread.once('error', disconnect);
    thread.once('exit', disconnect);
    return thread;
  };

  const request = (
    kind: WorkspaceRequest,
    data: unknown,
    speaker?: ArkVoice,
    scope?: string,
    systemIds?: readonly string[]
  ): Promise<unknown> =>
    new Promise((resolve, reject) => {
      if (closing) return reject(new Error('工作区正在关闭'));
      worker ??= start();
      const key = ++sequence;
      worker.postMessage({ key, kind, data, speaker, scope, systemIds });
      pending.set(key, (result) => {
        if (result === undefined) reject(new Error('本地工作区读写失败'));
        else resolve(result);
      });
    });

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      closing = true;
      abortAll();
      if (!worker) return resolve();
      worker.once('exit', () => resolve());
      worker.postMessage({ kind: 'close' });
    });

  return { request, close };
};
