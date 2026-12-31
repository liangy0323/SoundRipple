import type { ContentSuggestion } from '@soundripple/shared';
import { utilityProcess } from 'electron';
import type { ChatConnection, DirectorInput, DirectorJob, DirectorReport, DirectorResult, ReviewInput } from '@/types';
import { getAgentWorkerPath } from '@/utils';

/**
 * 每块原稿或一次选区校对独享一个受限的编导进程。
 * 凭据只沿父子进程通道发送。取消、异常或完成时销毁进程，不重发任务。
 */
const runInWorker = <T extends DirectorResult | string | number[] | ContentSuggestion[]>(
  job: DirectorJob,
  config: ChatConnection,
  signal: AbortSignal,
  report?: DirectorReport
): Promise<T> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('DIRECTOR_INTERRUPTED'));
    let child: Electron.UtilityProcess;
    try {
      child = utilityProcess.fork(getAgentWorkerPath(), [], { stdio: 'ignore', serviceName: 'SoundRipple AI 编导' });
    } catch {
      return reject(new Error('DIRECTOR_INTERRUPTED'));
    }

    let settled = false;
    const finish = (error?: string, result?: T): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (child.pid !== undefined) child.kill();
      // 校对无法确定发言人时，空串也是完整答复。
      if (result !== undefined) resolve(result);
      else reject(new Error(error ?? 'DIRECTOR_INTERRUPTED'));
    };

    const abort = (): void => finish('DIRECTOR_INTERRUPTED');
    // 分析和复核并行，按一次请求的时限另留进程启动和本地校验时间。
    const timeout = setTimeout(() => finish('DIRECTOR_TIMEOUT'), 330_000);
    signal.addEventListener('abort', abort, { once: true });
    child.once('exit', abort);
    child.once('error', abort);
    child.on('message', ({ error, result, activity }) => {
      if (settled) return;
      if (job.kind !== 'analyze' || !activity) return finish(error, result);
      const { start, end, since, analyzed, reviewed } = activity;
      if (
        Number.isSafeInteger(start) &&
        start >= job.input.offset &&
        Number.isSafeInteger(end) &&
        end > start &&
        end <= job.input.source.length &&
        Number.isSafeInteger(since) &&
        since > 0 &&
        typeof analyzed === 'boolean' &&
        typeof reviewed === 'boolean'
      ) {
        report?.({ start, end, since, analyzed, reviewed });
      }
    });
    child.once('spawn', () => {
      // 子进程启动前也可能收到暂停。此时不传密钥和原文。
      if (settled) return child.kill();
      try {
        child.postMessage({ job, config });
      } catch {
        abort();
      }
    });
  });

/**
 * 在同一份模型配置下执行原稿分析与独立复核。取消或超时时抛出编导错误码。
 */
export const runDirector = (
  input: DirectorInput,
  config: ChatConnection,
  signal: AbortSignal,
  report?: DirectorReport
): Promise<DirectorResult> => runInWorker({ kind: 'analyze', input }, config, signal, report);

/**
 * 仅请求一次选区归属建议，不写入剧本。无法判断返回空串，取消或响应无效时抛出编导错误码。
 */
export const runReview = (input: ReviewInput, config: ChatConnection, signal: AbortSignal): Promise<string> =>
  runInWorker({ kind: 'review', input }, config, signal);

/**
 * 只向当前模型发送一次选区复核请求。
 */
export const runContentReview = (
  input: ReviewInput,
  config: ChatConnection,
  signal: AbortSignal
): Promise<ContentSuggestion[]> => runInWorker({ kind: 'content', input }, config, signal);

/**
 * 一次只发送用户确认的单集原稿，模型仅建议排除行号。
 */
export const runCleanup = (input: string[], config: ChatConnection, signal: AbortSignal): Promise<number[]> =>
  runInWorker({ kind: 'cleanup', input }, config, signal);
