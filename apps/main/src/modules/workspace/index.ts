import type { TaskSnapshot, ArkVoice } from '@soundripple/shared';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

/**
 * 每个应用实例共用一个工作区连接。工作线程意外退出时释放等待中的调用。
 */
export const createWorkspace = (
  root: string,
  development: boolean,
  notify: (snapshot: TaskSnapshot) => void,
  existing = false,
  identity = '',
  verifyAssets = false
): {
  request: (
    kind: 'load' | 'save' | 'tasks' | 'clone',
    data: unknown,
    speaker?: ArkVoice,
    scope?: string
  ) => Promise<unknown>;
  close: () => Promise<void>;
} => {
  let worker: Worker | undefined;
  let sequence = 0;
  let closing = false;
  let retryAvailable = true;
  let busy = false;
  const pending = new Map<number, (result?: unknown) => void>();

  const start = (): Worker => {
    const thread = new Worker(join(__dirname, 'worker.js'), {
      workerData: { root, development, existing, identity, verifyAssets },
    });
    thread.on('message', ({ key, result, snapshot }) => {
      if (worker !== thread) return;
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
    kind: 'load' | 'save' | 'tasks' | 'clone',
    data: unknown,
    speaker?: ArkVoice,
    scope?: string
  ): Promise<unknown> =>
    new Promise((resolve, reject) => {
      if (closing) return reject(new Error('工作区正在关闭'));
      worker ??= start();
      const key = ++sequence;
      worker.postMessage({ key, kind, data, speaker, scope });
      pending.set(key, (result) => {
        if (result === undefined) reject(new Error('本地工作区读写失败'));
        else resolve(result);
      });
    });

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      closing = true;
      if (!worker) return resolve();
      worker.once('exit', () => resolve());
      worker.postMessage({ kind: 'close' });
    });

  return { request, close };
};
