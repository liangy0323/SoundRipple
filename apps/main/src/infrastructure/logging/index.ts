import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { IpcChannel, ThemeMode } from '@soundripple/shared';

const ROOT = resolve(__dirname, '../../../../..');
const DIRECTORY = join(ROOT, '.log');
const MAX_PENDING = 2048;
const LABELS = new Set(['channel', 'mode', 'state', 'errorCode', 'origin', 'reasonCode', 'taskId', 'requestId']);
const COUNTERS = new Set(['statusCode', 'exitCode', 'count', 'bytes', 'fileCount', 'segment']);

let traces: AsyncLocalStorage<string> | undefined;
let sessionId: string | undefined;
let pending = Promise.resolve();
let backlog = 0;
let hasWarned = false;

/**
 * 启动器只传递开发会话标记。写入位置固定由当前主进程产物推导，环境变量不能重定向日志。
 *
 * @returns 是否启用了开发日志，供启动层决定是否等待退出写盘。
 */
export const initDevLogs = (isPackaged: boolean, env: NodeJS.ProcessEnv, isEnabled: boolean): boolean => {
  traces = undefined;
  const root = env.SOUNDRIPPLE_DEV_ROOT;
  if (
    isPackaged !== false ||
    isEnabled !== true ||
    env.npm_lifecycle_event !== 'dev' ||
    !env.npm_config_user_agent?.startsWith('pnpm/') ||
    !root ||
    !isAbsolute(root) ||
    resolve(root) !== ROOT
  ) {
    return false;
  }
  traces = new AsyncLocalStorage<string>();
  sessionId = randomUUID();
  logDiagnostic('app', 'start');
  return true;
};

/**
 * 仅在开发日志开启时观察窗口生命周期。加载失败时不记录网址、脚本路径或异常原文。
 */
export const observeDevWindow = (win: BrowserWindow, mode: ThemeMode): void => {
  if (!traces) return;
  const startedAt = performance.now();
  logDiagnostic('window', 'created', { meta: { mode } });
  win.once('show', () => logDiagnostic('window', 'shown', { durationMs: performance.now() - startedAt }));
  win.webContents.on('did-fail-load', (_event, statusCode, _description, _url, isMainFrame) => {
    if (isMainFrame) logDiagnostic('renderer', 'load-failed', { meta: { statusCode } });
  });
  win.webContents.on('preload-error', () => logDiagnostic('renderer', 'preload-error'));
  win.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    logDiagnostic('renderer', 'process-gone', { meta: { reasonCode: reason, exitCode } });
  });
  win.on('unresponsive', () => logDiagnostic('window', 'unresponsive'));
  win.on('responsive', () => logDiagnostic('window', 'responsive'));
  win.once('closed', () => logDiagnostic('window', 'closed'));
};

const isIdentifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w.:-]{1,128}$/.test(value) && !/^(?:sk-|Bearer|AKLT)/i.test(value);

// 只接收固定业务标识、枚举和计数，忽略正文、文件路径和请求载荷等自由内容。
const safeFields = (meta: Record<string, unknown> = {}): Record<string, string | number> => {
  const fields: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (LABELS.has(key) && isIdentifier(value)) fields[key] = value;
    if (COUNTERS.has(key) && typeof value === 'number' && Number.isFinite(value)) fields[key] = value;
  }
  return fields;
};

/**
 * 记录一个诊断事件。按本地日期分文件，同一 IPC 调用中的异步操作自动复用追踪编号。
 * 队列有上限，磁盘异常仅在终端提醒一次，不能影响原操作或触发业务重试。
 *
 * @param scope 固定的模块标识。
 * @param event 固定的事件标识，禁止拼接用户输入。
 * @param options 耗时与允许写入的结构化字段。
 */
export const logDiagnostic = (
  scope: string,
  event: string,
  options?: { durationMs?: number; meta?: Record<string, unknown> }
): void => {
  if (!traces || backlog >= MAX_PENDING || !isIdentifier(scope) || !isIdentifier(event)) return;
  const now = new Date();
  const day = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const fields = safeFields(options?.meta);
  const hasFailed = /failed|error|rejected|unresponsive|process-gone/.test(event) || !!fields.errorCode;
  const record = JSON.stringify({
    at: now.toISOString(),
    level: hasFailed ? 'error' : 'info',
    process: scope === 'renderer' ? 'renderer' : 'main',
    sessionId,
    traceId: traces.getStore() ?? randomUUID(),
    scope,
    event,
    durationMs: Math.max(0, Math.round(options?.durationMs ?? 0)),
    result: hasFailed ? 'error' : 'ok',
    ...fields,
  });

  backlog++;
  pending = pending
    .then(async () => {
      await mkdir(DIRECTORY, { recursive: true });
      await appendFile(join(DIRECTORY, day + '.jsonl'), record + '\n', 'utf8');
    })
    .catch(() => {
      if (!hasWarned) console.warn('开发日志写入失败，请检查 .log 目录权限和磁盘空间。');
      hasWarned = true;
    })
    .finally(() => {
      backlog--;
    });
};

/**
 * 在主进程统一记录 IPC 起止和耗时。异常只保留错误码与应用内位置，原异常继续交给调用方。
 */
export const traceRendererRequest = <T>(channel: IpcChannel, handler: () => T | Promise<T>): T | Promise<T> => {
  if (!traces) return handler();
  return traces.run(randomUUID(), async () => {
    const start = performance.now();
    logDiagnostic('renderer', 'ipc-start', { meta: { channel } });
    try {
      const result = await handler();
      logDiagnostic('renderer', 'ipc-complete', { durationMs: performance.now() - start, meta: { channel } });
      return result;
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined;
      const frame =
        error instanceof Error
          ? error.stack?.match(/[\\/]dist[\\/]([\w./\\-]+\.[jt]s:\d+:\d+)\)?(?:\r?\n|$)/)?.[1]
          : undefined;
      logDiagnostic('renderer', 'ipc-error', {
        durationMs: performance.now() - start,
        meta: { channel, errorCode: isIdentifier(code) ? code : 'UNHANDLED', origin: frame?.replace(/[\\/]/g, '.') },
      });
      throw error;
    }
  });
};

/**
 * 正常退出前等待已排队的记录落盘。
 */
export const flushDevLogs = (): Promise<void> => pending;
