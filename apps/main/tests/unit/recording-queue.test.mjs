import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import {
  openDatabase,
  readWorkspace,
  saveWorkspace,
  findMaster,
  deliveredPath,
  exportTitle,
} from '../../dist/infrastructure/database/index.js';
import { schema } from '../../dist/infrastructure/database/schema.js';
import { versionTwo } from '../../dist/infrastructure/database/version-two.js';
import { versionThree } from '../../dist/infrastructure/database/version-three.js';
import { versionFour } from '../../dist/infrastructure/database/version-four.js';
import { readReviewInput } from '../../dist/infrastructure/database/suggestion.js';
import { previewProduction } from '../../dist/modules/workspace/preview.js';
import { StudioQueue } from '../../dist/modules/studio-tasks/scheduler.js';
import { waveHeader } from '../../dist/infrastructure/audio/wave.js';
import { stageRecording } from '../../dist/infrastructure/audio/index.js';
import { expectRecording } from '../../dist/infrastructure/database/recordings.js';
import { createWorkspace } from '../../dist/modules/workspace/index.js';
import { RecordingFailure } from '../../dist/modules/production/failure.js';
import { initDevLogs, flushDevLogs } from '../../dist/infrastructure/logging/index.js';
import { createRequire } from 'node:module';

const sample = (value) =>
  Buffer.concat([waveHeader(Buffer.from('0100010080bb00000077010002001000', 'hex'), 9600), Buffer.alloc(9600, value)]);
const voice = { id: 'ark:test-reader', name: '轻语', gender: '女', age: '青年', style: '' };
const scope = 'fixture';
const ids = [voice.id];
const receipt = (i) => ({ receipt: 'protected-' + i, durationMs: 120, requestId: 'test-' + i });

const fixture = (t, count = 1) => {
  const root = mkdtempSync(join(tmpdir(), 'sr-record-'));
  let db = new DatabaseSync(join(root, 'soundripple.sqlite'));
  db.exec(schema + versionTwo + versionThree + versionFour);
  db.close();
  db = openDatabase(root, true);
  const calls = [];
  const options = {};
  let queue;
  const open = () =>
    new StudioQueue(db, () => {}, 60000, undefined, {
      root,
      record: async (input, signal) => {
        calls.push(input);
        if (options.handler) return options.handler(input, signal);
        if (input.action === 'generate') return receipt(calls.filter((item) => item.action === 'generate').length);
        return { audio: sample(Number(input.receipt.split('-').at(-1))) };
      },
    });
  queue = open();
  t.after(async () => {
    await queue.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const create = (n) => {
    const rows = Array.from({ length: n }, (_, i) => '第' + (i + 1) + '句，' + '一盏灯。'.repeat(100));
    const {
      id,
      episodeIds: [episodeId],
    } = saveWorkspace(db, root, {
      kind: 'work',
      title: '单集',
      cover: 'door',
      episode: { title: '夜归', script: rows.join('\n') },
    });
    saveWorkspace(db, root, { kind: 'narrator', id, voiceId: voice.id }, false, voice);
    let at = 0;
    const lines = rows.map((text) => {
      const start = at;
      at += text.length + 1;
      return { speaker: '@narrator', start, end: at - 1, kind: 'narration' };
    });
    db.prepare('UPDATE episodes SET preparation_json=? WHERE id=?').run(
      JSON.stringify({ lines, reviewRev: 1 }),
      episodeId
    );
    const target = { id, episodeId, sourceRev: 1, scriptRev: 0, reviewRev: 1 };
    saveWorkspace(db, root, { ...target, kind: 'review', edit: { action: 'confirm' } }, false, undefined, scope, ids);
    return { ...target, reviewRev: 2 };
  };
  const target = create(count);
  const preview = (item = target) => previewProduction(db, item, scope, ids, root);
  const input = (item = target) => ({
    mode: 'record',
    dramaId: item.id,
    episodeId: item.episodeId,
    sourceRev: 1,
    operationId: randomUUID(),
    recording: { confirmed: true, token: preview(item).token, reviewRev: 2, scriptRev: 0 },
  });
  const task = (item = target) => queue.request('list').tasks.find((row) => row.episodeId === item.episodeId);
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      queue.tick();
      await setImmediate();
    }
  };
  const until = async (status, item = target) => {
    for (let i = 0; i < 500; i++) {
      if (task(item)?.status === status) return task(item);
      await tick();
    }
    assert.fail('状态不符合预期 ' + JSON.stringify(task(item)));
  };
  return {
    root,
    target,
    create,
    preview,
    task,
    input,
    tick,
    beginWrite: () => {
      queue.tick();
      queue.tick();
    },
    sync: () => queue.sync(),
    until,
    options,
    calls,
    get db() {
      return db;
    },
    start: (data = input(), account = scope) => queue.request('start', data, account, ids),
    control: (action, item = task()) => queue.request('control', { action, id: item.id, run: item.run }),
    load: () => readWorkspace(db, root, target.id).dramas[0].episodes[0].preparation,
    clear: () => queue.request('clear'),
    exportMaster: (id, target, withLrc = false) => queue.exportMaster(id, target, withLrc).tasks.at(-1),
    exports: () => queue.request('list').tasks.filter((item) => item.mode === 'export'),
    close: () => queue.close(),
    restart: () => {
      queue.close();
      db.close();
      db = openDatabase(root, true);
      queue = open();
    },
  };
};

const finished = async (t) => {
  const q = fixture(t, 2);
  q.start();
  await q.until('done');
  q.clear();
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'sr-delivery-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const id = q.load().master.id;
  const original = readFileSync(findMaster(q.db, q.root, id).path);
  const out = join(folder, '成品 · 夜归.wav');
  return { q, id, original, folder, out };
};

test('导出固定成片，换声不影响已排队的交付，清理完成记录保留历史', async (t) => {
  const { q, id, original, out } = await finished(t);
  const count = q.calls.length;
  assert.equal(exportTitle(q.db, q.root, id), '单集 - 第01集 - 夜归');
  const task = q.exportMaster(id, out);
  assert.equal(task.status, 'queued');
  assert.equal(task.delivery.filename, '成品 · 夜归.wav');
  assert.doesNotMatch(JSON.stringify(task), /sr-delivery|一盏灯|protected|speaker:/);
  assert.throws(() => q.exportMaster(id, out));
  assert.throws(() => deliveredPath(q.db, task.id));
  saveWorkspace(q.db, q.root, { kind: 'narrator', id: q.target.id, voiceId: 'ark:next' }, false, {
    ...voice,
    id: 'ark:next',
  });
  assert.throws(() => q.exportMaster(id, out + '.wav'));
  await q.until('done');
  assert.equal(q.load().stage, 'review');
  assert.deepEqual(readFileSync(deliveredPath(q.db, task.id)), original);
  q.restart();
  assert.equal(q.exports()[0].progress, 100);
  q.clear();
  assert.deepEqual(q.exports(), []);
  assert.throws(() => deliveredPath(q.db, task.id));
  assert.equal(q.db.prepare('SELECT count(*) AS n FROM exports').get().n, 1);
  assert.equal(q.calls.length, count);
  assert.deepEqual(readFileSync(out), original);
});

test('同名交付失败保留原文件和已完成状态，重选位置仅写文件，重复导出可独立定位', async (t) => {
  const { q, id, original, folder, out } = await finished(t);
  const calls = q.calls.length;
  writeFileSync(out, '已存在');
  const task = q.exportMaster(id, out);
  assert.equal((await q.until('failed')).reason, 'EXPORT_EXISTS');
  assert.equal(q.db.prepare('SELECT count(*) AS n FROM exports').get().n, 0);
  assert.equal(q.load().master.id, id);
  q.control('retry', task);
  assert.equal(q.task().status, 'failed');
  const first = q.exportMaster(id, join(folder, '一.wav'));
  assert.equal(q.exports().length, 1);
  const second = q.exportMaster(id, join(folder, '二.wav'));
  await q.tick();
  assert.deepEqual(
    q.exports().map((row) => row.status),
    ['running', 'queued']
  );
  for (let i = 0; i < 500 && q.exports()[1].status !== 'done'; i++) await q.tick();
  for (const item of [first, second]) assert.deepEqual(readFileSync(deliveredPath(q.db, item.id)), original);
  assert.equal(q.calls.length, calls);
  assert.equal(readFileSync(out, 'utf8'), '已存在');
  assert.equal(q.db.prepare('SELECT count(*) AS n FROM masters').get().n, 1);
});

test('取消写入或关库均撤销外部写权限，重启必须重新选址，录音和回听不受影响', async (t) => {
  const { q, id, original, folder, out } = await finished(t);
  const task = q.exportMaster(id, out);
  q.beginWrite();
  q.control('cancel', task);
  assert.equal(q.exports().length, 0);
  q.exportMaster(id, out);
  await q.close();
  q.restart();
  assert.equal(q.task().reason, 'EXPORT_INTERRUPTED');
  await q.tick(3);
  assert.deepEqual(readdirSync(folder), []);
  assert.equal(q.load().stage, 'done');
  q.exportMaster(id, out);
  await q.until('done');
  assert.deepEqual(readFileSync(out), original);
});

test('导出中归档作品立即撤销提交权，重开不会继续写出', async (t) => {
  const { q, id, out, folder } = await finished(t);
  q.exportMaster(id, out);
  q.beginWrite();
  saveWorkspace(q.db, q.root, { kind: 'archive', id: q.target.id });
  q.sync();
  await q.close();
  q.restart();
  assert.deepEqual(q.exports(), []);
  assert.deepEqual(readdirSync(folder), []);
  assert.throws(() => q.exportMaster(id, out));
});

test('旧库先备份，二次确认绑定本集和账号，重放只录一次，清理面板后成片仍可定位', async (t) => {
  const q = fixture(t);
  const backup = join(q.root, 'backups', readdirSync(join(q.root, 'backups'))[0], 'soundripple.sqlite');
  const db = new DatabaseSync(backup, { readOnly: true });
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
  db.close();
  const command = q.input();
  assert.throws(() => q.start(command, 'other'));
  assert.throws(() => q.start({ ...command, lines: [] }));
  assert.throws(() => q.start({ ...command, recording: { ...command.recording, confirmed: false } }));
  assert.equal(q.calls.length, 0);
  q.start(command);
  q.start(command);
  await q.until('done');
  q.start(command);
  assert.deepEqual(
    q.calls.map((c) => c.action),
    ['generate', 'download']
  );
  assert.deepEqual(q.calls[0].references, ['speaker://test-reader']);
  assert.equal(q.task().recording.durationMs, 120);
  const master = q.load().master;
  assert.equal(master.durationMs, 100);
  assert.deepEqual(q.task().recording.master, master);
  assert.doesNotMatch(JSON.stringify(q.task()), /protected|speaker:|一盏灯|fixture/);
  q.clear();
  q.restart();
  assert.equal(q.task(), undefined);
  assert.deepEqual(q.load().master, master);
  assert.ok(findMaster(q.db, q.root, master.id));
  assert.deepEqual(q.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('下载失败保留回执，重开只取文件，完成三段后按原文顺序拼接，损坏不能冒充已完成', async (t) => {
  const q = fixture(t, 3);
  assert.equal(q.preview().segments.length, 3);
  q.start();
  await q.tick(2);
  q.options.handler = () => {
    throw new Error('RECORDING_DOWNLOAD');
  };
  await q.until('failed');
  assert.equal(q.task().reason, 'RECORDING_DOWNLOAD');
  assert.throws(() => q.control('retry'));
  q.restart();
  assert.deepEqual(
    q.preview().segments.map((item) => item.action),
    ['download', 'record', 'record']
  );
  delete q.options.handler;
  q.start();
  await q.until('done');
  assert.deepEqual(
    q.calls.map((c) => c.action),
    ['generate', 'download', 'download', 'generate', 'download', 'generate', 'download']
  );
  const master = findMaster(q.db, q.root, q.load().master.id);
  const pcm = readFileSync(master.path).subarray(44);
  assert.deepEqual([pcm[0], pcm[9600], pcm[19200]], [1, 2, 3]);
  assert.equal(q.db.prepare('SELECT count(*) n FROM master_parts').get().n, 3);
  writeFileSync(master.path, '损坏');
  q.restart();
  assert.equal(q.load().stage, 'produce');
  assert.equal(q.load().master, undefined);
  assert.equal(findMaster(q.db, q.root, master.id), undefined);
  assert.ok(q.preview().segments.every((item) => item.action === 'reuse'));
  q.start();
  await q.until('done');
  assert.equal(q.calls.length, 7);
  assert.equal(q.load().master.durationMs, 300);
  assert.deepEqual(q.load().master.startsMs, [0, 100, 200]);
});

test('重启安全恢复下载，下一笔新录必须重新确认，只有剩余段计费', async (t) => {
  const q = fixture(t, 2);
  q.start();
  await q.tick(2);
  q.restart();
  await q.until('paused');
  assert.equal(q.task().reason, 'RECORDING_INTERRUPTED');
  assert.throws(() => q.control('resume'));
  assert.deepEqual(
    q.calls.map((c) => c.action),
    ['generate', 'download']
  );
  assert.deepEqual(
    q.preview().segments.map((item) => item.action),
    ['reuse', 'record']
  );
  q.start();
  await q.until('done');
  assert.equal(q.calls.length, 4);
  assert.equal(q.task().recording.durationMs, 120);
});

test('方舟诊断跨工作线程传回制作台并写入脱敏日志，重开后保留核账保护', { timeout: 10000 }, async (t) => {
  const q = fixture(t);
  const writes = [];
  const fs = createRequire(import.meta.url)('node:fs/promises');
  t.mock.method(fs, 'mkdir', async () => {});
  t.mock.method(fs, 'appendFile', async (_, line) => writes.push(JSON.parse(line)));
  t.after(() => initDevLogs(false, {}, false));
  assert.ok(
    initDevLogs(
      false,
      {
        SOUNDRIPPLE_DEV_ROOT: join(import.meta.dirname, '../../../..'),
        npm_lifecycle_event: 'dev',
        npm_config_user_agent: 'pnpm/12',
      },
      true
    )
  );
  const diagnostic = {
    action: 'generate',
    kind: 'service',
    statusCode: 400,
    errorCode: 'InvalidParameter',
    requestId: 'req-42',
  };
  const blocked = Promise.withResolvers();
  let calls = 0;
  const workspace = createWorkspace(
    q.root,
    false,
    (snapshot) => {
      const task = snapshot.tasks.find((row) => row.status === 'blocked');
      if (task) blocked.resolve(task);
    },
    true,
    '',
    false,
    undefined,
    async () => {
      calls++;
      throw new RecordingFailure('RECEIPT_UNKNOWN', diagnostic);
    }
  );
  try {
    const input = q.input();
    const plan = await workspace.request('production', q.target, undefined, scope, ids);
    input.recording.token = plan.token;
    await workspace.request('tasks', { action: 'start', input }, undefined, scope, ids);
    const task = await blocked.promise;
    assert.deepEqual(task.recording.diagnostic, diagnostic);
    await flushDevLogs();
    const entry = writes.find((row) => row.event === 'generate-failed');
    assert.equal(entry.taskId, task.id);
    assert.equal(entry.segment, 1);
    assert.equal(entry.reasonCode, 'RECEIPT_UNKNOWN');
    assert.equal(entry.statusCode, 400);
    assert.equal(entry.errorCode, diagnostic.errorCode);
    assert.equal(entry.requestId, diagnostic.requestId);
    assert.doesNotMatch(JSON.stringify(writes), /一盏灯|speaker:|file:|@音频/);
  } finally {
    await workspace.close();
  }
  q.restart();
  assert.equal(calls, 1);
  assert.deepEqual(q.task().recording.diagnostic, diagnostic);
  assert.equal(q.task().reason, 'RECEIPT_UNKNOWN');
  assert.match(q.preview().warning, /第1段/);
  assert.throws(() => q.start(q.input()));
});

test('输入被拒后回到编导，只改配音稿，保留原稿、已完成片段、恢复及撤销能力', async (t) => {
  const q = fixture(t, 2);
  let sent = 0;
  q.options.handler = async (input) => {
    if (input.action === 'download') return { audio: sample(1) };
    if (++sent === 1) return receipt(1);
    throw new RecordingFailure('RECEIPT_UNKNOWN', {
      action: 'generate',
      kind: 'service',
      statusCode: 400,
      errorCode: 'InputTextSensitiveContentDetected',
    });
  };
  q.start();
  const task = await q.until('blocked');
  assert.equal(task.recording.firstLine, 2);
  assert.equal(task.recording.lastLine, 2);
  const start = q.load().lines[1].start;
  const request = { ...q.target, instruction: '审核', starts: [start] };
  assert.throws(() => readReviewInput(q.db, request, true));
  q.control('cancel');
  assert.throws(() => readReviewInput(q.db, request));
  const before = readReviewInput(q.db, request, true).lines[0].text;
  assert.match(before, /第2句/);
  const save = (reviewRev, edit) =>
    saveWorkspace(q.db, q.root, { ...q.target, reviewRev, kind: 'review', edit }, false, undefined, scope, ids).review;
  const text = '窗亮了。';
  const polish = { action: 'polish', changes: [{ start, text }] };
  assert.throws(() => save(2, { action: 'polish', changes: [{ start, text: ' ' }] }));
  assert.throws(() => save(2, { action: 'polish', changes: [{ start: start + 1, text }] }));
  assert.equal(save(2, polish).stage, 'review');
  assert.throws(() => readReviewInput(q.db, request, true));
  assert.throws(() => save(2, polish));
  q.restart();
  assert.equal(q.load().lines[1].spokenText, text);
  assert.equal(readReviewInput(q.db, { ...request, reviewRev: 3 }, true).lines[0].text, text);
  save(3, { action: 'confirm' });
  const plan = q.preview({ ...q.target, reviewRev: 4 });
  assert.equal(plan.lines[1].text, text);
  assert.deepEqual(
    plan.segments.map((item) => item.action),
    ['reuse', 'record']
  );
  assert.equal(save(4, { action: 'restore', start }).lines[1].spokenText, undefined);
  assert.equal(readReviewInput(q.db, { ...request, reviewRev: 5 }, true).lines[0].text, before);
  assert.equal(save(5, { action: 'undo' }).lines[1].spokenText, text);
  assert.equal(sent, 2);
});

test('发送途中退出，结果未知不重发，必须在新清单中额外核账', async (t) => {
  const q = fixture(t);
  const deferred = Promise.withResolvers();
  q.options.handler = () => deferred.promise;
  q.start();
  await q.tick(2);
  q.restart();
  deferred.resolve(receipt(99));
  await q.tick(4);
  assert.equal(q.task().reason, 'RECEIPT_UNKNOWN');
  assert.equal(q.calls.length, 1);
  assert.match(q.preview().warning, /第1段/);
  const command = q.input();
  assert.throws(() => q.start(command));
  command.recording.acceptRisk = true;
  delete q.options.handler;
  q.start(command);
  await q.until('done');
  assert.equal(q.calls.length, 3);
  assert.ok(q.db.prepare("SELECT retry_confirmed_at FROM attempts WHERE state='unknown'").get().retry_confirmed_at);
});

test('在途暂停收妥回执，取消后下载过期单独确认，旧请求号和用量保留', async (t) => {
  const q = fixture(t);
  const deferred = Promise.withResolvers();
  q.options.handler = () => deferred.promise;
  q.start();
  await q.tick(2);
  q.control('pause');
  await q.tick();
  assert.equal(q.task().status, 'stopping');
  deferred.resolve(receipt(1));
  await q.until('paused');
  assert.equal(q.preview().segments[0].action, 'download');
  q.control('cancel');
  q.options.handler = () => {
    throw new Error('RECORDING_EXPIRED');
  };
  q.start();
  await q.until('blocked');
  assert.equal(q.task().reason, 'RECORDING_EXPIRED');
  assert.equal(q.preview().segments[0].action, 'record');
  assert.match(q.preview().warning, /核对用量/);
  assert.throws(() => q.start());
  assert.equal(q.db.prepare("SELECT usage_ms FROM attempts WHERE request_id='test-1'").get().usage_ms, 120);
});

test('新录与下载可并行，已排队的其他集先于下一段，退出后已确认未发出部分也需暂停', async (t) => {
  const q = fixture(t, 2);
  const other = q.create(1);
  q.start();
  q.start(q.input(other));
  await q.tick(3);
  assert.equal(q.task(other).status, 'running');
  await q.tick();
  assert.equal(q.calls.filter((c) => c.action === 'generate').length, 2);
  q.restart();
  await q.until('paused');
  await q.until('done', other);
  assert.equal(q.calls.filter((c) => c.action === 'generate').length, 2);
});

test('在途改声会先保留已付费回执，阻断后续派发和旧成片发布', async (t) => {
  const q = fixture(t, 2);
  const deferred = Promise.withResolvers();
  q.options.handler = () => deferred.promise;
  q.start();
  await q.tick(2);
  saveWorkspace(q.db, q.root, { kind: 'narrator', id: q.target.id, voiceId: 'ark:next' }, false, {
    ...voice,
    id: 'ark:next',
  });
  deferred.resolve(receipt(1));
  await q.until('blocked');
  assert.equal(q.task().reason, 'VOICE_CHANGED');
  assert.equal(q.db.prepare('SELECT request_id FROM attempts').get().request_id, 'test-1');
  assert.equal(q.calls.length, 1);
  assert.equal(q.load().stage, 'review');
});

test('已下载但未登记时强制退出，重启复核文件，不再请求下载或生成', async (t) => {
  const q = fixture(t);
  const deferred = Promise.withResolvers();
  q.start();
  await q.tick(2);
  q.options.handler = () => deferred.promise;
  await q.tick(2);
  assert.equal(q.calls[1].action, 'download');
  const data = sample(6);
  expectRecording(q.db, q.task().id, 2, data);
  stageRecording(q.root, data);
  assert.equal(q.db.prepare('SELECT count(*) n FROM assets').get().n, 0);
  q.restart();
  deferred.resolve({ audio: sample(2) });
  await q.until('done');
  assert.equal(q.calls.length, 2);
  const master = findMaster(q.db, q.root, q.load().master.id);
  assert.equal(readFileSync(master.path)[44], 6);
});

test('在途取消却没收到回执，仍有核账提示，主动取消记录后也不自动派发', async (t) => {
  const q = fixture(t);
  const pending = Promise.withResolvers();
  q.options.handler = () => pending.promise;
  q.start();
  await q.tick(2);
  q.control('cancel');
  pending.reject(new Error('网络中断'));
  await q.until('blocked');
  assert.equal(q.task().reason, 'RECEIPT_UNKNOWN');
  q.control('cancel');
  assert.match(q.preview().warning, /重复计费/);
  assert.throws(() => q.start());
  assert.equal(q.calls.length, 1);
});

test('已确认的请求正文或参考顺序被替换，已录文件丢失，都不能再派发付费请求', async (t) => {
  const q = fixture(t, 2);
  q.start();
  q.db.prepare("UPDATE segments SET request_json=json_set(request_json,'$.text','更改后的正文') WHERE step_no=2").run();
  await q.until('blocked');
  assert.equal(q.task().reason, 'SOURCE_CHANGED');
  assert.equal(q.calls.length, 0);
  q.start();
  await q.tick(4);
  const asset = q.db.prepare('SELECT asset_id FROM attempts WHERE state=?').get('succeeded').asset_id;
  rmSync(join(q.root, 'assets', asset));
  await q.until('failed');
  assert.equal(q.task().reason, 'RECORDING_MEDIA');
  assert.deepEqual(
    q.preview().segments.map((item) => item.action),
    ['download', 'record']
  );
  assert.equal(q.calls.length, 2);
});

test('成片按实际帧时长累加每段字幕，重启后回听与同名 LRC 使用相同的时间', async (t) => {
  const q = fixture(t, 2);
  let index = 0;
  q.options.handler = (input) => {
    if (input.action === 'generate') return receipt(++index);
    const n = Number(input.receipt.split('-')[1]);
    return {
      audio: sample(n),
      subtitles: '1\n00:00:00,020 --> 00:00:00,095\n第' + n + '句，' + '一盏灯。'.repeat(100),
    };
  };
  q.start();
  await q.until('done');
  const master = q.task().recording.master;
  assert.deepEqual(master.startsMs, [20, 120]);
  assert.equal(master.estimated, false);
  q.restart();
  assert.deepEqual(q.load().master, master);
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'sr-subtitles-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  q.clear();
  const out = join(folder, '成片.WAV');
  const task = q.exportMaster(master.id, out, true);
  assert.doesNotMatch(JSON.stringify(task), /一盏灯/);
  await q.until('done');
  const lrc = readFileSync(join(folder, '成片.lrc'), 'utf8');
  assert.match(lrc, /^\[00:00\.02\]第1句/);
  assert.match(lrc, /\r\n\[00:00\.12\]第2句/);
  assert.deepEqual(readFileSync(out), readFileSync(findMaster(q.db, q.root, master.id).path));
  writeFileSync(findMaster(q.db, q.root, master.id).path, '损坏');
  q.restart();
  assert.ok(q.preview().segments.every((item) => item.action === 'reuse'));
  q.start();
  await q.until('done');
  assert.deepEqual(q.load().master.startsMs, [20, 120]);
  assert.equal(q.load().master.estimated, false);
  q.db.prepare("UPDATE task_steps SET checkpoint_json=NULL WHERE phase='segment'").run();
  q.db
    .prepare(
      "UPDATE task_steps SET checkpoint_json=json_remove(checkpoint_json,'$.recording.master.startsMs') WHERE step_no=1"
    )
    .run();
  const old = q.load().master;
  assert.deepEqual(old.startsMs, [0, 100]);
  assert.equal(old.estimated, true);
  assert.equal(q.calls.length, 4);
});
