import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const fs = require('node:fs/promises');
const { initDevLogs, flushDevLogs, logDiagnostic, traceRendererRequest } = require('../../dist/infrastructure/logging');
const root = resolve(import.meta.dirname, '../../../..');
const env = { SOUNDRIPPLE_DEV_ROOT: root, npm_lifecycle_event: 'dev', npm_config_user_agent: 'pnpm/12' };

// 单测替换磁盘操作，避免测试记录混入开发者当天的排查日志。
const setup = (t) => {
  const mkdir = t.mock.method(fs, 'mkdir', async () => {});
  const writes = [];
  t.mock.method(fs, 'appendFile', async (path, line) => writes.push({ path, line }));
  t.after(() => initDevLogs(false, {}, false));
  return { mkdir, writes };
};

it('打包版、关闭开关、非 pnpm dev 或错误工作区均不创建日志目录', async (t) => {
  const { mkdir, writes } = setup(t);
  for (const [isPackaged, isEnabled, override] of [
    [true, true, {}],
    [false, false, {}],
    [false, true, { npm_lifecycle_event: 'dev:verbose' }],
    [false, true, { npm_lifecycle_event: 'test' }],
    [false, true, { npm_config_user_agent: 'npm/11' }],
    [false, true, { SOUNDRIPPLE_DEV_ROOT: undefined }],
    [false, true, { SOUNDRIPPLE_DEV_ROOT: '.' }],
    [false, true, { SOUNDRIPPLE_DEV_ROOT: join(root, 'apps') }],
  ]) {
    assert.equal(initDevLogs(isPackaged, { ...env, ...override }, isEnabled), false);
    assert.equal(
      traceRendererRequest('app:get-info', () => 42),
      42
    );
    logDiagnostic('app', 'skip');
  }
  await flushDevLogs();
  assert.equal(mkdir.mock.callCount(), 0);
  assert.equal(writes.length, 0);
});

it('按本地日期写入，区分并发请求，丢弃敏感字段并保留原异常', async (t) => {
  const { writes } = setup(t);
  assert.equal(initDevLogs(false, env, true), true);
  const error = Object.assign(new Error('不可落盘的正文'), { code: 'EACCES' });
  const first = traceRendererRequest('theme:set-mode', async () => {
    await Promise.resolve();
    logDiagnostic('theme', 'changed', {
      meta: { mode: 'light', token: 'secret', requestId: 'sk-secret', path: 'private.txt', count: 2 },
    });
    return 'secret';
  });
  await assert.rejects(
    traceRendererRequest('file:pick-open', () => {
      throw error;
    }),
    (caught) => caught === error
  );
  assert.equal(await first, 'secret');
  await flushDevLogs();
  const entries = writes.map(({ path, line }) => {
    assert.doesNotMatch(line, /secret|private|不可落盘/);
    assert.ok(line.endsWith('\n'));
    const entry = JSON.parse(line);
    const date = new Date(entry.at);
    const day = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    assert.equal(path, join(root, '.log', day + '.jsonl'));
    return entry;
  });
  assert.equal(new Set(entries.map((entry) => entry.sessionId)).size, 1);
  const changed = entries.find((entry) => entry.event === 'changed');
  assert.equal(changed.mode, 'light');
  assert.equal(changed.count, 2);
  const events = (id) => entries.filter((entry) => entry.traceId === id).map((entry) => entry.event);
  assert.deepEqual(events(changed.traceId), ['ipc-start', 'changed', 'ipc-complete']);
  const failure = entries.find((entry) => entry.event === 'ipc-error');
  assert.deepEqual(events(failure.traceId), ['ipc-start', 'ipc-error']);
  assert.equal(failure.level, 'error');
  assert.equal(failure.errorCode, 'EACCES');
});

it('磁盘不可写时只提醒一次，不影响业务结果或重试操作', async (t) => {
  const { mkdir } = setup(t);
  const warn = t.mock.method(console, 'warn', () => {});
  mkdir.mock.mockImplementation(async () => {
    throw new Error('ENOSPC');
  });
  assert.equal(initDevLogs(false, env, true), true);
  const handle = t.mock.fn(() => 'ok');
  assert.equal(await traceRendererRequest('window:get-state', handle), 'ok');
  await flushDevLogs();
  assert.equal(handle.mock.callCount(), 1);
  assert.equal(warn.mock.callCount(), 1);
});
