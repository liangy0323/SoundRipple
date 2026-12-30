import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openDatabase, readWorkspace, saveWorkspace } from '../../dist/infrastructure/database/index.js';
import { schema } from '../../dist/infrastructure/database/schema.js';
import { StudioQueue } from '../../dist/modules/studio-tasks/scheduler.js';

const directory = () => mkdtempSync(join(tmpdir(), 'sr-queue-'));
const work = { kind: 'work', cover: 'door', title: '示例' };
const script = '清晨😀。\r\n阿青：“走吧。”\n“是谁？”\n'.repeat(50);
const setup = (t) => {
  const root = directory();
  const db = openDatabase(root);
  const queue = new StudioQueue(db, () => {}, 60000);
  t.after(() => {
    queue.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const save = (input, speaker) => saveWorkspace(db, root, input, true, speaker);
  const { id } = save(work);
  const create = () => ({
    dramaId: id,
    episodeId: save({ ...work, id, episode: { script, title: '' } }).episodeIds[0],
    sourceRev: 1,
    mode: 'prepare',
    operationId: randomUUID(),
  });
  const list = () => queue.request('list').tasks;
  const start = (input) => queue.request('start', input).tasks.find((task) => task.episodeId === input.episodeId);
  const control = (task, action) => queue.request('control', { id: task.id, run: task.run, action });
  const tick = (count = 1) => {
    for (let n = 0; n < count; n++) queue.tick();
  };
  return { root, db, queue, save, id, create, list, start, control, tick };
};

test('旧库升级先备份文件，缺失原件时不改版本，补回原件后可重试', (t) => {
  const root = directory();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'soundripple.sqlite');
  const bytes = Buffer.from('测试封面');
  const key = createHash('sha256').update(bytes).digest('hex');
  let db = new DatabaseSync(path);
  db.exec(schema);
  db.prepare("INSERT INTO assets VALUES('a',?,'image/png',?,?,1)").run(key, bytes.length, key);
  db.exec("INSERT INTO dramas(id,title,cover_id,created_at,edited_at) VALUES('d','旧作品','a',1,1)");
  db.close();
  assert.throws(() => openDatabase(root));
  db = new DatabaseSync(path);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get().n, 10);
  db.close();
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'assets', key), bytes);
  db = openDatabase(root);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 6);
  assert.equal(readWorkspace(db, root).dramas[0].dramaTitle, '旧作品');
  db.close();
  const backups = join(root, 'backups');
  const saved = readdirSync(backups).find((name) => readdirSync(join(backups, name, 'assets')).includes(key));
  assert.deepEqual(readFileSync(join(backups, saved, 'assets', key)), bytes);
  db = new DatabaseSync(join(backups, saved, 'soundripple.sqlite'), { readOnly: true });
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
  db.close();
});

test('同集互斥、重放去重、停止结算、暂停让位、继续排队、旧轮次控制失效', (t) => {
  const { db, create, save, start, control, list, tick } = setup(t);
  const a = create();
  const first = start(a);
  assert.equal(start(a).id, first.id);
  assert.equal(start({ ...a, operationId: randomUUID() }).id, first.id);
  assert.throws(() => start({ ...a, episodeId: create().episodeId }));
  assert.throws(() => start({ ...create(), sourceRev: 2 }));
  assert.throws(() => start({ ...create(), dramaId: '不存在' }));
  const second = start(create()),
    third = start(create());
  tick(3);
  assert.deepEqual(
    list().map((row) => row.status),
    ['running', 'queued', 'queued']
  );
  const progress = list()[0].progress;
  control(first, 'pause');
  assert.equal(list()[0].status, 'stopping');
  tick(2);
  assert.equal(list().find((item) => item.id === first.id).progress, progress);
  assert.equal(list().find((item) => item.id === second.id).status, 'running');
  assert.throws(() => save({ kind: 'source', id: a.dramaId, episodeId: a.episodeId, script: '改稿' }));
  control(first, 'resume');
  control(first, 'cancel');
  assert.deepEqual(
    list().map((row) => row.id),
    [second.id, third.id, first.id]
  );
  control(third, 'cancel');
  assert.equal(db.prepare('SELECT count(*) AS n FROM attempts WHERE task_id=?').get(third.id).n, 0);
  tick(55);
  assert.deepEqual(
    list().map((row) => row.status),
    ['done', 'done']
  );
  assert.equal(db.prepare('SELECT count(*) AS n FROM attempts WHERE task_id=?').get(first.id).n, 2);
});

test('按原文区间恢复同一结果，清理任务记录不删除分句，也不重放历史操作', (t) => {
  const { create, start, tick, queue, list, save } = setup(t);
  const a = create();
  start(a);
  tick(30);
  assert.ok(!JSON.stringify(list()).includes('清晨'));
  queue.request('clear');
  assert.equal(list().length, 0);
  const ranges = queue.request('result', a);
  assert.equal(ranges.length, 200);
  assert.equal(script.slice(ranges[0].start, ranges[0].end), '清晨😀。');
  assert.equal(ranges[2].speaker, '');
  assert.equal(ranges.map((line) => script.slice(line.start, line.end)).join(''), script.replace(/[\r\n]/g, ''));
  assert.equal(start(a), undefined);
  save({ kind: 'source', id: a.dramaId, episodeId: a.episodeId, script: '新原稿' });
  assert.throws(() => queue.request('result', a));
  assert.throws(() => start({ ...a, operationId: randomUUID() }));
});

test('中断恢复不丢进度，暂停不自启，未知请求不得自动重发', (t) => {
  const { db, queue, start, create, tick, list, control } = setup(t);
  const a = start(create());
  const b = start(create());
  tick(4);
  const before = list()[0];
  control(b, 'pause');
  const recovered = new StudioQueue(db, () => {}, 60000);
  recovered.tick();
  const resumed = list().find((row) => row.id === a.id);
  assert.equal(resumed.progress, before.progress);
  assert.ok(resumed.run > before.run);
  assert.equal(list().find((row) => row.id === b.id).status, 'paused');
  db.prepare("UPDATE attempts SET charge_key='test' WHERE task_id=? AND state='sending'").run(a.id);
  recovered.close();
  assert.equal(list().find((row) => row.id === a.id).status, 'blocked');
  assert.equal(db.prepare("SELECT state FROM attempts WHERE charge_key='test'").get().state, 'unknown');
  control(resumed, 'retry');
  queue.tick();
  assert.equal(list().find((row) => row.id === a.id).reason, 'RECEIPT_UNKNOWN');
  assert.equal(db.prepare("SELECT count(*) AS n FROM attempts WHERE state='sending'").get().n, 0);
});

const narrator = (save, id, name) => {
  const voiceId = 'ark:' + name;
  save({ kind: 'narrator', id, voiceId }, { id: voiceId, name, age: '青年', gender: '女', style: '' });
};

const confirm = (save, task, lines) => {
  const input = { kind: 'review', id: task.dramaId, episodeId: task.episodeId, sourceRev: 1, scriptRev: 0 };
  save({ ...input, reviewRev: 0, edit: { action: 'open' } });
  save({
    ...input,
    reviewRev: 1,
    edit: { action: 'assign', speaker: '@narrator', starts: lines.map((line) => line.start) },
  });
  save({ ...input, reviewRev: 2, edit: { action: 'confirm' } });
};

test('模拟制作与其他集分析并行，换声阻止旧任务提交，归档后不再写回', (t) => {
  const { db, save, id, create, start, queue, list, tick } = setup(t);
  narrator(save, id, 'v');
  const a = create();
  start(a);
  tick(30);
  const lines = queue.request('result', a).map(({ start, end }) => ({ start, end, speaker: '@narrator' }));
  confirm(save, a, lines);
  start({ ...a, mode: 'record', operationId: randomUUID(), lines });
  start(create());
  tick(2);
  assert.deepEqual(
    list().map((row) => row.status),
    ['running', 'running']
  );
  narrator(save, id, 'v2');
  tick();
  assert.equal(list().find((row) => row.mode === 'record').reason, 'VOICE_CHANGED');
  save({ kind: 'archive', id });
  tick(30);
  assert.equal(list().length, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM attempts WHERE state='sending'").get().n, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('历史演示结束只恢复已确认剧本，不冒充成片，换声后回到校对', (t) => {
  const { db, root, save, id, create, start, tick, queue } = setup(t);
  narrator(save, id, 'a');
  const a = create();
  start(a);
  tick(30);
  const lines = queue.request('result', a).map(({ start, end }) => ({ start, end, speaker: '@narrator' }));
  confirm(save, a, lines);
  start({ ...a, mode: 'record', operationId: randomUUID(), lines });
  tick(30);
  queue.request('clear');
  const stage = () => readWorkspace(db, root).dramas[0].episodes[0].preparation.stage;
  assert.equal(stage(), 'produce');
  narrator(save, id, 'b');
  assert.equal(stage(), 'review');
});

test('强制中止工作线程，重开工作区后同一任务从已保存位置继续', { timeout: 12000 }, async (t) => {
  const root = directory();
  const db = openDatabase(root);
  const { id, episodeIds } = saveWorkspace(db, root, { ...work, episode: { title: '', script } });
  db.close();
  const spawn = () =>
    new Worker(new URL('../../dist/modules/workspace/worker.js', import.meta.url), {
      workerData: { root, development: false },
    });
  let thread = spawn();
  t.after(async () => {
    await thread.terminate();
    rmSync(root, { recursive: true, force: true });
  });
  const waitFor = async (check) => {
    for (;;) {
      const [{ snapshot }] = await once(thread, 'message');
      const task = snapshot?.tasks[0];
      if (task && check(task)) return task;
    }
  };
  thread.postMessage({
    key: 1,
    kind: 'tasks',
    data: {
      action: 'start',
      input: { operationId: randomUUID(), dramaId: id, episodeId: episodeIds[0], mode: 'prepare', sourceRev: 1 },
    },
  });
  const before = await waitFor((task) => task.progress > 0);
  await thread.terminate();
  thread = spawn();
  const resumed = await waitFor((task) => task.status === 'running');
  assert.equal(resumed.id, before.id);
  assert.ok(resumed.run > before.run);
  assert.ok(resumed.progress >= before.progress);
  const done = await waitFor((task) => task.status === 'done');
  assert.equal(done.lineCount, 200);
  const exit = once(thread, 'exit');
  thread.postMessage({ kind: 'close' });
  await exit;
});
