import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';

import {
  cloneStorage,
  openDatabase,
  readProductionInput,
  readReviewInput,
  readWorkspace,
  saveWorkspace,
  seedSamples,
} from '../../dist/infrastructure/database/index.js';
import { schema } from '../../dist/infrastructure/database/schema.js';
import { versionTwo } from '../../dist/infrastructure/database/version-two.js';
import { versionThree } from '../../dist/infrastructure/database/version-three.js';
import { analyzeBlock } from '../../dist/modules/director/index.js';
import { StudioQueue } from '../../dist/modules/studio-tasks/scheduler.js';
import { previewProduction } from '../../dist/modules/workspace/preview.js';

const work = { kind: 'work', cover: 'door', title: '夜班列车' };
const director = { modelId: 'm', baseUrl: 'https://example.invalid', model: 'test' };
const narrator = (start, end) => ({ start, end, kind: 'narration', speaker: '@narrator' });
const withRevision = ([first, ...rest], scriptRev = 1) => [{ ...first, scriptRev }, ...rest];
const rootPath = () => mkdtempSync(join(tmpdir(), 'sr-director-'));

const setup = (t) => {
  const root = rootPath();
  const calls = [];
  const run = (input, scope, signal, report) =>
    new Promise((resolve, reject) => calls.push({ input, scope, signal, report, resolve, reject }));
  let db = openDatabase(root);
  const connect = () => new StudioQueue(db, () => {}, 60000, run);
  let queue = connect();
  t.after(() => {
    queue.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const save = (input, speaker, systemIds, scope) => saveWorkspace(db, root, input, true, speaker, scope, systemIds);
  const { id } = save(work);
  const create = (script = '甲。乙。') => ({
    dramaId: id,
    episodeId: save({ ...work, id, episode: { script, title: '' } }).episodeIds[0],
    sourceRev: 1,
    mode: 'prepare',
    operationId: randomUUID(),
    director,
  });
  return {
    get db() {
      return db;
    },
    save,
    id,
    clone: (command) => cloneStorage(db, root, command),
    calls,
    create,
    task: (input) => queue.request('list').tasks.find((item) => item.episodeId === input.episodeId),
    request: (...args) => queue.request(...args),
    start: (input) => queue.request('start', input, 'scope'),
    control: (task, action) => queue.request('control', { id: task.id, run: task.run, action }),
    tick: (count = 1) => {
      for (let i = 0; i < count; i++) queue.tick();
    },
    reopen: () => {
      queue.close();
      db.close();
      db = openDatabase(root, true);
      queue = connect();
      return readWorkspace(db, root);
    },
  };
};

test('编导并发分析和复核分别上报，先完成复核不会提前推进已保存进度或传出原稿', async (t) => {
  const q = setup(t);
  const input = q.create('车停了。');
  q.start(input);
  q.tick(2);
  const [call] = q.calls;
  const reads = [];
  const running = analyzeBlock(call.input, () => new Promise((resolve) => reads.push(resolve)), call.report);
  const first = q.task(input);
  assert.equal(first.activity.start, 0);
  assert.equal(first.activity.end, 4);
  assert.equal(first.activity.analyzed, false);
  const result = JSON.stringify({ lines: [[1, 1, 'narration', '旁白']] });
  const revision = q.request('list').revision;
  reads[1](result);
  await setImmediate();
  const half = q.task(input);
  assert.equal(half.activity.reviewed, true);
  assert.equal(half.activity.analyzed, false);
  assert.equal(half.progress, 0);
  assert.equal(half.lineCount, 0);
  assert.ok(q.request('list').revision > revision);
  assert.doesNotMatch(JSON.stringify(half), /车停了|旁白/);
  reads[0](result);
  call.resolve(await running);
  await setImmediate();
  assert.equal(q.task(input).status, 'done');
  assert.equal(q.task(input).activity, undefined);
});
test('暂停与继续隔离前一轮的标注状态，忽略迟到上报', (t) => {
  const q = setup(t);
  const input = q.create();
  q.start(input);
  q.tick(2);
  const [call] = q.calls;
  const activity = { start: 0, end: 4, since: Date.now(), analyzed: true, reviewed: false };
  call.report(activity);
  q.control(q.task(input), 'pause');
  q.tick();
  assert.equal(q.task(input).activity, undefined);
  q.control(q.task(input), 'resume');
  q.tick(2);
  call.report(activity);
  assert.equal(q.task(input).activity, undefined);
});
test('两集排队，第一集交给用户选角时自动开始第二集。清空任务与重开都不丢失分角稿', async (t) => {
  const q = setup(t);
  const first = q.create('车停了。\r\n“是谁？”');
  const second = q.create();
  assert.throws(() => q.request('start', first));
  q.start(first);
  q.start(first);
  q.start(second);
  q.tick(3);
  assert.equal(q.calls.length, 1);
  assert.equal(q.calls[0].scope, 'scope');
  assert.equal(q.task(first).status, 'running');
  assert.equal(q.task(second).status, 'queued');
  assert.doesNotMatch(JSON.stringify(q.request('list')), /车停了|example\.invalid|scope/);
  const result = await analyzeBlock(q.calls[0].input, async () =>
    JSON.stringify({
      lines: [
        [1, 1, 'narration', '旁白'],
        [2, 2, 'dialogue', '许川'],
      ],
    })
  );
  q.calls[0].resolve(result);
  await setImmediate();
  assert.equal(q.task(first).status, 'done');
  assert.equal(q.task(first).lineCount, 2);
  q.tick(2);
  assert.equal(q.task(second).status, 'running');
  assert.equal(q.calls.length, 2);
  q.calls[1].resolve({ end: 4, lines: [narrator(0, 4)] });
  await setImmediate();
  q.request('clear');
  q.start(first);
  assert.equal(q.request('list').tasks.length, 0);
  const { episodes } = q.reopen().dramas[0];
  assert.equal(episodes[0].preparation.stage, 'cast');
  assert.equal(episodes[0].preparation.directed, true);
  assert.equal(episodes[0].script, '车停了。\r\n“是谁？”');
  const saved = [result.lines[0], { ...result.lines[1], candidateRev: 1 }];
  assert.deepEqual(episodes[0].preparation.lines, saved);
  assert.equal(episodes[0].preparation.lines[1].candidate, '许川');
  assert.ok(episodes[0].preparation.lines[1].issue);
  assert.equal(episodes[0].preparation.scriptRev, 1);
  assert.deepEqual(q.request('result', first), withRevision(saved));
  assert.equal(episodes[1].preparation.stage, 'cast');
  assert.deepEqual(q.db.prepare('PRAGMA foreign_key_check').all(), []);
});

const voice = { id: 'ark:test-voice', name: '溪流', age: '青年', gender: '女', style: '清亮' };
const character = { name: '许川', role: 'lead', voiceId: voice.id, description: '' };
const dialogue = '“谁呀？”\n心想，还是走吧。\n“再见。”\n“等等！”';

const postscript = '正文。\r\n（ps：某作者的新书开了！求推荐求收藏！）\r\n------------';

test('编导 · 两轮请求均保留用户确认的篇末附言和分隔线', async (t) => {
  const q = setup(t);
  const task = q.create(postscript);
  q.start(task);
  q.tick(2);
  const call = q.calls[0];
  let rounds = 0;
  const result = await analyzeBlock(call.input, async ({ user }) => {
    rounds++;
    const { source } = JSON.parse(user);
    assert.equal(source.map(([, text]) => text).join(''), postscript);
    return JSON.stringify({ lines: source.map(([i]) => [i, i, 'narration', '旁白']) });
  });
  assert.equal(rounds, 2);
  assert.equal(result.end, postscript.length);
  assert.ok(result.lines.every((line) => !line.excluded?.some((x) => x.reason === 'author-note')));
  call.resolve(result);
  await setImmediate();
  assert.equal(q.task(task).status, 'done');
  assert.equal(q.request('result', task).length, result.lines.length);
  assert.equal(q.reopen().dramas[0].episodes[0].script, postscript);
});

const legacyPostscript = async (t) => {
  const q = setup(t);
  q.save({ kind: 'narrator', id: q.id, voiceId: voice.id }, voice);
  const task = q.create(postscript);
  const start = postscript.indexOf('（');
  const end = postscript.indexOf('）') + 1;
  const lines = [
    { ...narrator(0, 3), excluded: [{ start: 3, end: start, reason: 'spacing' }] },
    { start, end, kind: 'note', speaker: '', candidate: '某作者', issue: '请确认作者' },
    { ...narrator(end + 2, postscript.length), excluded: [{ start: end, end: end + 2, reason: 'spacing' }] },
  ];
  q.start(task);
  q.tick(2);
  q.calls[0].resolve({ end: postscript.length, lines });
  await setImmediate();
  assert.equal(q.task(task).status, 'done');
  // 模拟旧版已完成但尚未人工校对的剧本。
  q.db
    .prepare("UPDATE episodes SET preparation_json=json_remove(preparation_json,'$.keepFullSource') WHERE id=?")
    .run(task.episodeId);
  const target = { id: q.id, episodeId: task.episodeId, sourceRev: 1, scriptRev: 1 };
  const edit = (reviewRev, edit) => q.save({ ...target, kind: 'review', reviewRev, edit }, undefined, [voice.id]);
  const read = (reviewRev) => readProductionInput(q.db, { ...target, reviewRev }, '', [voice.id]).lines;
  return { q, task, lines, edit, read };
};

test('旧版未校对稿 · 不用重分析或为作者选声，拆句确认后只录正文', async (t) => {
  const { q, task, edit, read } = await legacyPostscript(t);
  const episode = q.reopen().dramas[0].episodes[0];
  assert.equal(episode.script, postscript);
  assert.equal(episode.preparation.lines.length, 1);
  assert.deepEqual(q.request('result', task), withRevision(episode.preparation.lines));
  edit(0, { action: 'open' });
  edit(1, { action: 'split', start: 0, offset: 1, first: '@narrator', second: '@narrator' });
  edit(2, { action: 'confirm' });
  assert.deepEqual(
    read(3).map((line) => line.text),
    ['正', '文。']
  );
  assert.equal(q.calls.length, 1);

  const forged = { ...narrator(0, 1), excluded: [{ start: 1, end: postscript.length, reason: 'author-note' }] };
  q.db
    .prepare("UPDATE episodes SET preparation_json=json_set(preparation_json,'$.lines',json(?)) WHERE id=?")
    .run(JSON.stringify([forged]), task.episodeId);
  assert.throws(() => read(3));
});

test('旧版人工校对稿 · 既有朗读范围不因附言识别而被改写', async (t) => {
  const { q, task, lines, edit, read } = await legacyPostscript(t);
  lines[1] = { ...narrator(lines[1].start, lines[1].end), kind: 'note', checked: true };
  q.db
    .prepare('UPDATE episodes SET preparation_json=? WHERE id=?')
    .run(JSON.stringify({ scriptRev: 1, reviewRev: 1, lines }), task.episodeId);
  assert.deepEqual(q.reopen().dramas[0].episodes[0].preparation.lines, lines);
  edit(1, { action: 'confirm' });
  assert.deepEqual(
    read(2).map((line) => line.text),
    postscript.split('\r\n')
  );
});

test('台词删除 · 手动删掉附言前句后仍可略过剩余分隔线，撤销只恢复未删的句子', async (t) => {
  const { q, task, lines, edit, read } = await legacyPostscript(t);
  lines[1] = { ...narrator(lines[1].start, lines[1].end), checked: true };
  q.db
    .prepare('UPDATE episodes SET preparation_json=? WHERE id=?')
    .run(JSON.stringify({ scriptRev: 1, reviewRev: 1, lines }), task.episodeId);
  const partial = edit(1, { action: 'delete', starts: [lines[1].start] }).review.lines;
  assert.equal(partial.length, 2);
  assert.equal(edit(2, { action: 'skipAuthorNote' }).review.lines.length, 1);
  assert.deepEqual(edit(3, { action: 'undo' }).review.lines, partial);
  edit(4, { action: 'skipAuthorNote' });
  edit(5, { action: 'confirm' });
  assert.deepEqual(
    read(6).map((line) => line.text),
    ['正文。']
  );
});

test('台词删除 · 删除末句时保留已经略过的作者附言，改派后也不恢复', async (t) => {
  const { edit, read } = await legacyPostscript(t);
  edit(0, { action: 'open' });
  edit(1, { action: 'split', start: 0, offset: 1, first: '@narrator', second: '@narrator' });
  edit(2, { action: 'delete', starts: [1] });
  const { review } = edit(3, { action: 'assign', starts: [0], speaker: '@narrator' });
  assert.deepEqual(
    review.lines[0].excluded.map((item) => item.reason),
    ['deleted', 'spacing', 'author-note']
  );
  edit(4, { action: 'confirm' });
  assert.deepEqual(read(5), [{ speaker: '@narrator', kind: 'narration', text: '正' }]);
});

const finishCastingScript = async (q) => {
  q.tick(2);
  const call = q.calls.at(-1);
  const lines = [
    [1, 1, 'dialogue', '许先生'],
    [2, 3, 'thought', '许先生'],
    [4, 4, 'dialogue', '阿宁', '可能是电话另一端的声音'],
    [5, 5, 'dialogue', ''],
  ];
  call.resolve(await analyzeBlock(call.input, async () => JSON.stringify({ lines })));
  await setImmediate();
};

test('选角 · 新人物署名不进入录制，关联角色后仍须处理独立复核提出的疑点', async (t) => {
  const q = setup(t);
  const { characterId } = q.save({ kind: 'character', id: q.id, character }, voice);
  const script = '许先生：你好。';
  const task = q.create(script);
  q.start(task);
  q.tick(2);
  const call = q.calls[0];
  const issue = '请核对说话人是否为许先生';
  const line = [1, 2, 'dialogue', '许先生'];
  let rounds = 0;
  const result = await analyzeBlock(call.input, async ({ user }) => {
    assert.deepEqual(JSON.parse(user).source, [
      [1, '许先生：'],
      [2, '你好。'],
    ]);
    return JSON.stringify({ lines: [++rounds === 1 ? line : [...line, issue]] });
  });
  assert.equal(rounds, 2);
  call.resolve(result);
  await setImmediate();
  assert.equal(q.task(task).status, 'done');

  const target = { id: q.id, episodeId: task.episodeId, sourceRev: 1, scriptRev: 1 };
  const candidate = { episodeId: task.episodeId, name: '许先生', scriptRev: 1 };
  const { linked } = q.save({ kind: 'link', id: q.id, characterId, candidate });
  assert.equal(linked.length, 1);
  assert.equal(linked[0].issue, issue);
  assert.deepEqual(linked[0].excluded, [{ start: 0, end: 4, reason: 'label' }]);
  const edit = (reviewRev, edit) => q.save({ ...target, kind: 'review', reviewRev, edit }, undefined, [voice.id]);
  edit(0, { action: 'open' });
  assert.throws(() => edit(1, { action: 'confirm' }), /需要核对/);
  edit(1, { action: 'assign', starts: [linked[0].start], speaker: characterId });
  edit(2, { action: 'confirm' });
  const { lines } = readProductionInput(q.db, { ...target, reviewRev: 3 }, '', [voice.id]);
  assert.deepEqual(lines, [{ speaker: characterId, kind: 'dialogue', text: '你好。' }]);
});

test('选角 · 关联已有角色和新建角色只解决本集同名候选，保留其他校对疑问与原始判断', async (t) => {
  const q = setup(t);
  const { characterId } = q.save({ kind: 'character', id: q.id, character }, voice);
  const a = q.create(dialogue);
  const b = q.create(dialogue);
  q.start(a);
  await finishCastingScript(q);
  q.start(b);
  await finishCastingScript(q);
  const before = q.request('result', a);
  const candidate = { episodeId: a.episodeId, name: '许先生', scriptRev: before[0].candidateRev };
  const link = { kind: 'link', id: q.id, characterId, candidate };
  const { linked } = q.save(link);
  assert.equal(linked.length, 2);
  assert.deepEqual(
    linked.map((line) => line.speaker),
    [characterId, characterId]
  );
  assert.ok(linked.every((line) => !line.candidate && !line.candidateRev));
  assert.deepEqual(linked[0].excluded, before[0].excluded);
  assert.equal(linked[0].issue, undefined);
  assert.match(linked[1].issue, /分界/);
  assert.throws(() => q.save(link), /候选角色已变化/);
  const added = q.save(
    {
      kind: 'character',
      id: q.id,
      character: { ...character, name: '陈宁' },
      candidate: { ...candidate, name: '阿宁' },
    },
    voice
  );
  assert.equal(added.linked.length, 1);
  assert.equal(added.linked[0].speaker, added.characterId);
  assert.equal(added.linked[0].issue, '可能是电话另一端的声音');
  const after = [...linked, ...added.linked, before[3]];
  assert.deepEqual(q.request('result', a), withRevision(after));
  q.request('clear');
  const { episodes, characters } = q.reopen().dramas[0];
  assert.equal(characters.length, 2);
  assert.deepEqual(episodes[0].preparation.lines, after);
  assert.deepEqual(withRevision(episodes[1].preparation.lines), before);
  assert.deepEqual(q.request('result', a), withRevision(after));
  assert.equal(
    q.db
      .prepare("SELECT count(*) AS n FROM script_lines WHERE episode_id=? AND candidate='许先生' AND speaker='unknown'")
      .get(a.episodeId).n,
    2
  );
});

test('选角 · 跨剧关联和不存在的候选均拒绝，角色、音色、创作记录在同一事务中回滚', async (t) => {
  const q = setup(t);
  const a = q.create(dialogue);
  q.start(a);
  await finishCastingScript(q);
  const before = q.request('result', a);
  const candidate = { episodeId: a.episodeId, name: '许先生', scriptRev: 1 };
  const other = q.save(work);
  const { characterId } = q.save({ kind: 'character', id: other.id, character }, voice);
  for (const id of [q.id, other.id]) {
    assert.throws(() => q.save({ kind: 'link', id, characterId, candidate }), /检查本集剧本与角色/);
  }
  const counts = () =>
    q.db
      .prepare(
        `SELECT (SELECT count(*) FROM characters) AS roles,
    (SELECT count(*) FROM voices) AS voices, (SELECT count(*) FROM voice_versions) AS versions,
    (SELECT sum(edit_count) FROM activity) AS edits`
      )
      .get();
  const saved = counts();
  const newVoice = { ...voice, id: 'ark:new-voice' };
  const create = { kind: 'character', id: q.id, character: { ...character, voiceId: newVoice.id } };
  assert.throws(() => q.save({ ...create, candidate: { ...candidate, name: '另一个人' } }, newVoice), /候选角色已变化/);
  assert.deepEqual(counts(), saved);
  assert.equal(q.db.isTransaction, false);
  assert.deepEqual(q.request('result', a), before);
  assert.ok(q.save({ ...create, candidate }, newVoice).characterId);
  assert.deepEqual(q.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('选角 · 重新分析期间不能关联，同一原稿分析出新版本后旧弹窗不能提交', async (t) => {
  const q = setup(t);
  const { characterId } = q.save({ kind: 'character', id: q.id, character }, voice);
  const a = q.create(dialogue);
  q.start(a);
  await finishCastingScript(q);
  const candidate = { episodeId: a.episodeId, name: '许先生', scriptRev: 1 };
  const link = { kind: 'link', id: q.id, characterId, candidate };
  q.start({ ...a, operationId: randomUUID() });
  assert.throws(() => q.save(link), /检查本集剧本与角色/);
  await finishCastingScript(q);
  const latest = q.request('result', a);
  assert.equal(latest[0].candidateRev, 2);
  assert.throws(() => q.save(link), /剧本已变化/);
  assert.throws(
    () =>
      q.save(
        {
          kind: 'character',
          id: q.id,
          character: { ...character, name: '许先生' },
          candidate,
        },
        voice
      ),
    /剧本已变化/
  );
  assert.equal(q.reopen().dramas[0].characters.length, 1);
  assert.deepEqual(q.request('result', a), latest);
  assert.equal(q.save({ ...link, candidate: { ...candidate, scriptRev: 2 } }).linked.length, 2);
});

test('暂停、重启和取消中断在途请求，旧回包无效。继续时只从已复核的检查点开始', async (t) => {
  const q = setup(t);
  const a = q.create();
  const b = q.create();
  q.start(a);
  q.tick(2);
  q.calls[0].resolve({ end: 2, lines: [narrator(0, 2)] });
  await setImmediate();
  q.tick();
  assert.equal(q.task(a).progress, 50);
  q.control(q.task(a), 'pause');
  assert.equal(q.calls[1].signal.aborted, true);
  q.tick();
  q.control(q.task(a), 'resume');
  q.tick(2);
  q.start(b);
  assert.equal(q.calls[2].input.offset, 2);
  q.reopen();
  assert.equal(q.calls[2].signal.aborted, true);
  assert.equal(q.task(a).reason, 'DIRECTOR_INTERRUPTED');
  assert.equal(q.task(b).status, 'paused');
  q.tick(3);
  assert.equal(q.calls.length, 3);
  q.control(q.task(a), 'resume');
  q.tick(2);
  const tail = { end: 4, lines: [narrator(2, 4)] };
  q.calls[2].resolve(tail);
  q.calls[1].resolve(tail);
  await setImmediate();
  assert.throws(() => q.request('result', a));
  assert.equal(q.calls[3].input.offset, 2);
  q.calls[3].resolve(tail);
  await setImmediate();
  const saved = q.request('result', a);
  assert.deepEqual(saved, withRevision([narrator(0, 2), narrator(2, 4)]));
  q.start({ ...a, operationId: randomUUID() });
  q.tick(2);
  q.control(q.task(a), 'cancel');
  q.tick();
  assert.ok(q.calls[4].signal.aborted);
  q.calls[4].resolve({ end: 4, lines: [narrator(0, 4)] });
  await setImmediate();
  assert.deepEqual(q.request('result', a), saved);
  assert.equal(q.task(a), undefined);
});

test('复核格式错误或漏掉片段时透传原因，手动重试保留上一段检查点', async (t) => {
  const q = setup(t);
  const task = q.create('甲。乙。丙。');
  q.start(task);
  q.tick(2);
  q.calls[0].resolve({ end: 2, lines: [narrator(0, 2)] });
  await setImmediate();
  const valid = JSON.stringify({ lines: [[1, 2, 'narration', '旁白']] });
  for (const [reason, invalid] of [
    ['DIRECTOR_FORMAT', '{'],
    ['DIRECTOR_COVERAGE', JSON.stringify({ lines: [[1, 1, 'narration', '旁白']] })],
  ]) {
    q.tick(2);
    const call = q.calls.at(-1);
    assert.equal(call.input.offset, 2);
    let rounds = 0;
    call.resolve(analyzeBlock(call.input, async () => (++rounds === 1 ? valid : invalid)));
    await setImmediate();
    assert.equal(rounds, 2);
    assert.equal(q.task(task).reason, reason);
    assert.equal(q.task(task).status, 'failed');
    assert.equal(q.task(task).progress, 33);
    q.tick(3);
    assert.equal(q.calls.at(-1), call);
    q.control(q.task(task), 'retry');
  }
  q.tick(2);
  const retry = q.calls.at(-1);
  assert.equal(retry.input.offset, 2);
  retry.resolve(await analyzeBlock(retry.input, async () => valid));
  await setImmediate();
  assert.deepEqual(q.request('result', task), withRevision([narrator(0, 2), narrator(2, 6)]));
});

test('漏字、越权角色和伪造排除项均拒绝，失败不重发。重新分析完成才替换上一版', async (t) => {
  const q = setup(t);
  const a = q.create();
  q.start(a);
  q.tick(2);
  const prior = [narrator(0, 4)];
  q.calls[0].resolve({ end: 4, lines: prior });
  await setImmediate();
  q.start({ ...a, operationId: randomUUID() });
  for (const line of [
    narrator(1, 4),
    { ...narrator(0, 4), speaker: 'other-drama' },
    { ...narrator(1, 4), excluded: [{ start: 0, end: 1, reason: 'spacing' }] },
    { ...narrator(0, 2), excluded: [{ start: 2, end: 4, reason: 'author-note' }] },
  ]) {
    q.tick(2);
    q.calls.at(-1).resolve({ end: 4, lines: [line] });
    await setImmediate();
    assert.equal(q.task(a).reason, 'DIRECTOR_RESPONSE');
    assert.deepEqual(q.request('result', a), withRevision(prior));
    q.tick(3);
    assert.equal(q.task(a).status, 'failed');
    q.control(q.task(a), 'retry');
  }
  q.tick(2);
  const changed = [narrator(0, 2), narrator(2, 4)];
  q.calls.at(-1).resolve({ end: 4, lines: changed });
  await setImmediate();
  assert.deepEqual(q.request('result', a), withRevision(changed, 2));
  assert.equal(q.db.prepare('SELECT count(*) AS n FROM scripts WHERE completed_at IS NOT NULL').get().n, 2);
});

test('在途变更本剧角色阻止旧结果发布，归档立即中断该剧后续分析', async (t) => {
  const q = setup(t);
  const a = q.create();
  q.start(a);
  q.tick(2);
  seedSamples(q.db, [{ id: 'v', name: '声音', age: '青年', gender: '女', source: 'system', style: '' }]);
  q.save({ kind: 'character', id: q.id, character: { name: '阿宁', voiceId: 'v', role: 'lead', description: '乘客' } });
  q.calls[0].resolve({ end: 4, lines: [narrator(0, 4)] });
  await setImmediate();
  assert.equal(q.task(a).reason, 'DIRECTOR_CHANGED');
  q.control(q.task(a), 'cancel');
  q.start({ ...a, operationId: randomUUID() });
  q.tick(2);
  assert.equal(q.calls[1].input.characters[0].name, '阿宁');
  q.save({ kind: 'archive', id: q.id });
  q.tick();
  assert.ok(q.calls[1].signal.aborted);
  assert.equal(q.task(a), undefined);
});

test('校对只能在已核对的原文内拆句，心声引导语改回旁白后重开仍是叙述', async (t) => {
  const q = setup(t);
  q.save({ kind: 'narrator', id: q.id, voiceId: voice.id }, voice);
  const { characterId } = q.save({ kind: 'character', id: q.id, character }, voice);
  const a = q.create('“好。”\r\n心想，走吧。');
  q.start(a);
  q.tick(2);
  const reply = JSON.stringify({
    lines: [
      [1, 1, 'dialogue', '许川'],
      [2, 3, 'thought', '许川'],
    ],
  });
  q.calls[0].resolve(await analyzeBlock(q.calls[0].input, async () => reply));
  await setImmediate();
  const lines = [
    { start: 1, end: 3, speaker: characterId },
    { start: 6, end: 9, speaker: '@narrator' },
    { start: 9, end: 12, speaker: characterId },
  ];
  const record = { ...a, mode: 'record', director: undefined, operationId: randomUUID() };
  assert.throws(() => q.start({ ...record, lines }), /重新确认/);
  const edit = (reviewRev, edit) =>
    q.save({ kind: 'review', id: q.id, episodeId: a.episodeId, sourceRev: 1, scriptRev: 1, reviewRev, edit }).review;
  edit(0, { action: 'open' });
  edit(1, { action: 'split', start: 6, offset: 3, first: '@narrator', second: characterId });
  assert.equal(edit(2, { action: 'confirm' }).stage, 'produce');
  assert.throws(() => q.start({ ...record, lines: lines.slice(1) }));
  assert.throws(() => q.start({ ...record, lines: [{ ...lines[0], end: 4 }, ...lines.slice(1)] }));
  q.start({ ...record, lines });
  q.tick(30);
  const saved = q.reopen().dramas[0].episodes[0].preparation.lines;
  assert.deepEqual(
    saved.map(({ kind }) => kind),
    ['dialogue', 'narration', 'thought']
  );
});

test('v3 升级保留旧的本地分句，备份仍是原版库', (t) => {
  const root = rootPath();
  const filename = 'soundripple.sqlite';
  let db = new DatabaseSync(join(root, filename));
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  db.exec(schema + versionTwo + versionThree);
  const { episodeIds } = saveWorkspace(db, root, { ...work, episode: { title: '', script: '旧稿' } });
  const lines = [{ start: 0, end: 2, speaker: '@narrator' }];
  db.prepare('UPDATE episodes SET preparation_json=? WHERE id=?').run(JSON.stringify({ lines }), episodeIds[0]);
  db.close();
  db = openDatabase(root, true);
  assert.deepEqual(readWorkspace(db, root).dramas[0].episodes[0].preparation, { stage: 'cast', lines });
  db.close();
  const [backup] = readdirSync(join(root, 'backups'));
  db = new DatabaseSync(join(root, 'backups', backup, filename), { readOnly: true });
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3);
});

const reviewCase = async (t) => {
  const q = setup(t);
  const add = (name, id = q.id) =>
    q.save({ kind: 'character', id, character: { ...character, name } }, voice).characterId;
  const hero = add('宋怀昭');
  const other = add('老陈');
  const never = add('导航女声');
  const source = '“喂？老陈？”\r\n他放下手机。\n“还在吗？”\n“我😀到了。”';
  const task = q.create(source);
  const proposal = [
    [1, 2, 'dialogue', '老陈'],
    [3, 3, 'narration', '旁白'],
    [4, 4, 'dialogue', '老陈'],
    [5, 5, 'dialogue', ''],
  ];
  const finish = async () => {
    q.tick(2);
    const call = q.calls.at(-1);
    call.resolve(await analyzeBlock(call.input, async () => JSON.stringify({ lines: proposal })));
    await setImmediate();
    assert.equal(q.task(task).status, 'done');
  };
  q.start(task);
  await finish();
  const command = { kind: 'review', id: q.id, episodeId: task.episodeId, sourceRev: 1, scriptRev: 1 };
  const save = (reviewRev, edit, systemIds) => q.save({ ...command, reviewRev, edit }, undefined, systemIds).review;
  const load = () => q.reopen().dramas.find((d) => d.id === q.id).episodes[0];
  const assign = (starts, speaker) => ({ action: 'assign', starts, speaker });
  q.save({ kind: 'narrator', id: q.id, voiceId: voice.id }, voice);
  const draft = save(0, { action: 'open' });
  const starts = draft.lines.map((line) => line.start);
  return { q, source, task, hero, other, never, add, command, save, load, finish, assign, draft, starts };
};

test('AI 判断只读选中句和本剧角色，拒绝重复、越界、过期选区', async (t) => {
  const { q, command, other, starts, save, assign, hero } = await reviewCase(t);
  const input = { ...command, reviewRev: 1, starts: [starts[2], starts[0]], instruction: '谁在发言', director };
  const data = readReviewInput(q.db, input);
  assert.deepEqual(data.lines, [
    { speaker: other, text: '喂？老陈？' },
    { speaker: other, text: '还在吗？' },
  ]);
  assert.ok(data.speakers.some(({ id }) => id === '@narrator'));
  for (const invalid of [
    { id: randomUUID() },
    { sourceRev: 2 },
    { scriptRev: 2 },
    { starts: [] },
    { starts: [starts[0], starts[0]] },
    { starts: [starts[0], starts[1] + 1] },
  ])
    assert.throws(() => readReviewInput(q.db, { ...input, ...invalid }));
  save(1, assign([starts[0]], hero));
  assert.throws(() => readReviewInput(q.db, input));
});

test('台词校对 · 只改选中句，跨重启撤销上次批量改派，逐句保存不动编导稿和原稿', async (t) => {
  const { q, source, hero, other, save, load, assign, draft, starts } = await reviewCase(t);
  assert.equal(draft.stage, 'review');
  assert.equal(draft.lines[0].speaker, other);
  assert.deepEqual(save(1, { action: 'open' }), draft);
  const hand = save(1, assign([starts[0]], hero));
  assert.equal(hand.lines[0].checked, true);
  assert.equal(hand.lines[0].speaker, hero);
  assert.deepEqual(hand.lines.slice(1), draft.lines.slice(1));
  const batch = save(2, assign([starts[2], starts[0]], '@narrator'));
  assert.equal(batch.lines[0].kind, 'narration');
  assert.equal(batch.lines[2].kind, 'narration');
  assert.deepEqual(batch.lines[3], draft.lines[3]);
  assert.deepEqual(batch.lines[1], draft.lines[1]);
  q.request('clear');
  assert.deepEqual(load().preparation, batch);
  const undone = save(3, { action: 'undo' });
  assert.deepEqual(undone.lines, hand.lines);
  assert.throws(() => save(4, { action: 'undo' }), /没有可撤销/);
  assert.throws(() => save(4, { action: 'confirm' }), /需要核对/);
  const repaired = save(4, assign([starts[3]], hero));
  const episode = load();
  assert.equal(episode.script, source);
  assert.deepEqual(episode.preparation, repaired);
  assert.equal(
    q.db.prepare('SELECT character_id FROM script_lines ORDER BY ordinal LIMIT 1').get().character_id,
    other
  );
  const confirmed = save(5, { action: 'confirm' }, [voice.id]);
  assert.equal(confirmed.stage, 'produce');
  assert.deepEqual(load().preparation, confirmed);
  assert.equal(q.db.prepare("SELECT count(*) n FROM tasks WHERE kind='record'").get().n, 0);
  assert.equal(save(6, { action: 'undo' }).stage, 'review');
  assert.deepEqual(load().preparation.lines, hand.lines);
});

test('台词删除 · 拒绝空选、删光、伪造和过期操作，单句删除与撤销跨重启生效', async (t) => {
  const { q, command, draft, starts, save, load, source } = await reviewCase(t);
  const edit = { action: 'delete', starts: [starts[1]] };
  for (const bad of [[], starts, [starts[1], starts[1]], [-1], [starts[1], starts[2] + 1], [1.5]]) {
    assert.throws(() => save(1, { action: 'delete', starts: bad }));
  }
  assert.throws(() => save(1, { ...edit, excluded: [{ start: 1, end: 4, reason: 'deleted' }] }));
  for (const mismatch of [{ id: q.save(work).id }, { scriptRev: 2 }, { sourceRev: 2 }]) {
    assert.throws(() => q.save({ ...command, reviewRev: 1, edit, ...mismatch }));
  }
  assert.deepEqual(load().preparation, draft);
  const changed = save(1, edit);
  assert.equal(changed.lines.length, 3);
  assert.deepEqual(changed.previous, draft.lines);
  assert.throws(() => save(1, edit), /版本/);
  assert.throws(() => save(2, edit), /已变化/);
  const episode = load();
  assert.equal(episode.script, source);
  assert.deepEqual(episode.preparation, changed);
  assert.deepEqual(save(2, { action: 'undo' }).lines, draft.lines);
  assert.deepEqual(load().preparation.lines, draft.lines);
  assert.equal(q.calls.length, 1);
});

test('台词删除 · 连续批量删除首尾及待核对句，清单只使用保留下来的台词和音色', async (t) => {
  const { q, command, starts, save, load, draft } = await reviewCase(t);
  save(1, { action: 'delete', starts: [starts[3], starts[0]] });
  const kept = save(2, { action: 'delete', starts: [starts[2]] });
  assert.equal(kept.lines.length, 1);
  assert.deepEqual(
    kept.lines[0].excluded.filter((item) => item.reason === 'deleted'),
    [0, 2, 3].map((i) => ({ start: starts[i], end: draft.lines[i].end, reason: 'deleted' }))
  );
  assert.throws(() => save(3, { action: 'delete', starts: [starts[1]] }), /保留/);
  save(3, { action: 'confirm' }, [voice.id]);
  assert.equal(load().preparation.stage, 'produce');
  const plan = previewProduction(q.db, { ...command, reviewRev: 4 }, '', [voice.id]);
  assert.deepEqual(plan.lines, [{ speaker: '@narrator', text: '他放下手机。', kind: 'narration' }]);
  assert.deepEqual(
    plan.cast.map((role) => role.id),
    ['@narrator']
  );
});

test('台词删除 · 拆句前后可删除，伪造省略范围不能跨句、漏字或切开表情', async (t) => {
  const { q, command, starts, save, hero, other } = await reviewCase(t);
  save(1, { action: 'split', start: starts[3], offset: 3, first: hero, second: hero });
  save(2, { action: 'delete', starts: [starts[3], starts[1]] });
  save(3, { action: 'split', start: starts[0], offset: 2, first: other, second: other });
  save(4, { action: 'delete', starts: [starts[0]] });
  const { lines } = save(5, { action: 'confirm' }, [voice.id]);
  const read = () => readProductionInput(q.db, { ...command, reviewRev: 6 }, '', [voice.id]).lines;
  assert.deepEqual(
    read().map((line) => line.text),
    ['老陈？', '还在吗？', '到了。']
  );

  const update = q.db.prepare(
    "UPDATE episodes SET preparation_json=json_set(preparation_json,'$.lines',json(?)) WHERE id=?"
  );
  for (const change of [{ start: starts[2] }, { end: starts[3] + 2 }, { end: starts[3] + 4 }, { reason: 'spacing' }]) {
    const tampered = structuredClone(lines);
    const deleted = tampered.flatMap((line) => line.excluded ?? []).find((item) => item.start === starts[3]);
    assert.equal(deleted.reason, 'deleted');
    Object.assign(deleted, change);
    update.run(JSON.stringify(tampered), command.episodeId);
    assert.throws(read, /范围/);
  }
});

test('台词校对 · 越界、重复选择、半个表情及伪造正文全部拒绝，拆句分配两端引号', async (t) => {
  const { q, hero, add, save, load, source, assign, draft, starts } = await reviewCase(t);
  const foreign = add('外剧角色', q.save(work).id);
  const start = starts[3];
  const split = { action: 'split', start, first: '@narrator', second: hero, offset: 3 };
  for (const bad of [
    assign([], hero),
    assign([start, start], hero),
    assign([start, start + 1], hero),
    assign([start], foreign),
    { ...assign([start], hero), text: '改写正文' },
    { action: 'confirm', lines: [] },
    { ...split, first: foreign },
    { ...split, offset: 2 },
    { ...split, offset: 5 },
    { ...split, offset: 6 },
  ])
    assert.throws(() => save(1, bad));
  assert.deepEqual(load().preparation, draft);
  const result = save(1, split);
  const [left, right] = result.lines.slice(-2);
  assert.equal(left.kind, 'narration');
  assert.equal(right.kind, 'dialogue');
  assert.equal(left.issue, undefined);
  assert.ok(left.checked && right.checked);
  assert.deepEqual([...(left.excluded ?? []), ...(right.excluded ?? [])], draft.lines[3].excluded);
  assert.equal(source.slice(left.start, left.end) + source.slice(right.start, right.end), '我😀到了。');
  assert.deepEqual(load().preparation, result);
  assert.deepEqual(save(2, { action: 'undo' }).lines, draft.lines);
});

test('台词校对 · 拒绝跨作品、过期版本和在途重分析，分析成功后才切换到新版', async (t) => {
  const { q, task, command, hero, save, load, finish, assign, starts } = await reviewCase(t);
  const edit = assign([starts[0]], hero);
  const draft = save(1, edit);
  assert.throws(() => save(1, edit), /版本/);
  assert.throws(() => q.save({ ...command, id: q.save(work).id, reviewRev: 2, edit }));
  assert.throws(() => q.save({ ...command, sourceRev: 2, reviewRev: 2, edit }));
  q.start({ ...task, operationId: randomUUID() });
  assert.throws(() => save(2, edit), /未结束/);
  q.control(q.task(task), 'pause');
  assert.throws(() => save(2, edit), /未结束/);
  q.control(q.task(task), 'cancel');
  assert.deepEqual(load().preparation, draft);
  q.start({ ...task, operationId: randomUUID() });
  await finish();
  assert.throws(() => save(0, { action: 'open' }), /版本/);
  const current = load().preparation;
  assert.equal(current.scriptRev, 2);
  assert.equal(current.stage, 'cast');
  assert.equal(current.previous, undefined);
  assert.equal(current.lines[0].checked, undefined);
});

test('台词校对 · 确认时检查出场音色，换声再换回也不恢复旧确认', async (t) => {
  const { q, hero, never, save, load, assign, starts } = await reviewCase(t);
  const fixed = save(1, assign([starts[3]], hero));
  assert.throws(() => save(2, { action: 'confirm' }, []), /音色/);
  q.db.prepare('UPDATE voice_versions SET expires_at=1 WHERE voice_id=?').run(voice.id);
  assert.throws(() => save(2, { action: 'confirm' }, [voice.id]), /音色/);
  q.db.prepare('UPDATE voice_versions SET expires_at=NULL WHERE voice_id=?').run(voice.id);
  assert.equal(save(2, { action: 'confirm' }, [voice.id]).stage, 'produce');
  const alternative = { ...voice, id: 'ark:another' };
  q.save(
    { kind: 'character', id: q.id, character: { ...character, id: never, name: '导航女声', voiceId: alternative.id } },
    alternative
  );
  assert.equal(load().preparation.stage, 'produce');
  for (const item of [alternative, voice]) q.save({ kind: 'narrator', id: q.id, voiceId: item.id }, item);
  const restored = load().preparation;
  assert.equal(restored.stage, 'review');
  assert.deepEqual(restored.lines, fixed.lines);
  assert.equal(save(3, { action: 'confirm' }, [voice.id]).stage, 'produce');
  assert.equal(save(4, { action: 'open' }).stage, 'review');
  assert.equal(load().preparation.stage, 'review');
});

test('制作清单 · 从已确认的原稿区间生成，旁白优先，同声角色分列，重启后读取不影响任务与进度', async (t) => {
  const { q, command, hero, other, starts, save, load } = await reviewCase(t);
  const target = { ...command, reviewRev: 3 };
  save(1, { action: 'split', start: starts[3], offset: 3, first: '@narrator', second: hero });
  save(2, { action: 'confirm' }, [voice.id]);
  const read = () => readProductionInput(q.db, target, '', [voice.id]);
  const { lines, cast } = read();
  assert.deepEqual(lines, [
    { speaker: other, text: '喂？老陈？', kind: 'dialogue' },
    { speaker: '@narrator', text: '他放下手机。', kind: 'narration' },
    { speaker: other, text: '还在吗？', kind: 'dialogue' },
    { speaker: '@narrator', text: '我😀', kind: 'narration' },
    { speaker: hero, text: '到了。', kind: 'dialogue' },
  ]);
  assert.deepEqual(
    cast.map(({ id, name }) => [id, name]),
    [
      ['@narrator', '旁白'],
      [hero, '宋怀昭'],
      [other, '老陈'],
    ]
  );
  assert.ok(
    cast.every((item) => item.version && item.version === cast[0].version && item.reference === 'speaker://test-voice')
  );
  assert.equal(load().preparation.stage, 'produce');
  q.db.exec('PRAGMA query_only=ON');
  try {
    assert.deepEqual(read(), { lines, cast });
    const plan = previewProduction(q.db, target, '', [voice.id]);
    assert.deepEqual(plan.lines, lines);
    assert.equal(plan.segments.length, 1);
    const [segment] = plan.segments;
    assert.deepEqual(segment.slots, { '@narrator': 1, [hero]: 1, [other]: 1 });
    assert.deepEqual([segment.start, segment.end, segment.action], [0, lines.length, 'record']);
    assert.doesNotMatch(JSON.stringify(plan), /speaker:\/\/|"(?:reference|version|references)"\s*:/);
    assert.equal(q.db.prepare("SELECT count(*) n FROM tasks WHERE kind='record'").get().n, 0);
  } finally {
    q.db.exec('PRAGMA query_only=OFF');
  }
});

test('制作清单 · 拒绝未确认、过期、在途、已下架及校对后改派的旧方案', async (t) => {
  const { q, command, hero, starts, save, assign, task } = await reviewCase(t);
  const read = (patch = {}, ids = [voice.id]) =>
    readProductionInput(q.db, { ...command, reviewRev: 3, ...patch }, '', ids);
  save(1, assign([starts[3]], hero));
  assert.throws(() => read({ reviewRev: 2 }));
  save(2, { action: 'confirm' }, [voice.id]);
  for (const patch of [
    { id: q.save(work).id },
    { episodeId: randomUUID() },
    { sourceRev: 2 },
    { scriptRev: 0 },
    { reviewRev: 2 },
  ])
    assert.throws(() => read(patch));
  assert.throws(() => read({}, []), /音色/);
  q.db.exec('UPDATE voice_versions SET revoked_at=1');
  assert.throws(() => read(), /音色/);
  q.db.exec('UPDATE voice_versions SET revoked_at=NULL');
  q.start({ ...task, operationId: randomUUID() });
  assert.throws(() => read(), /任务/);
  q.control(q.task(task), 'cancel');
  const next = { ...voice, id: 'ark:second' };
  q.save({ kind: 'narrator', id: q.id, voiceId: next.id }, next);
  const ids = [voice.id, next.id];
  assert.throws(() => read({}, ids));
  save(3, { action: 'confirm' }, ids);
  assert.equal(read({ reviewRev: 4 }, ids).cast[0].reference, 'speaker://second');
  save(4, assign([starts[0]], hero));
  assert.throws(() => read({ reviewRev: 4 }, ids));
  save(5, { action: 'confirm' }, ids);
  assert.equal(read({ reviewRev: 6 }, ids).lines[0].speaker, hero);
});

test('制作清单 · 不接受残缺、重叠和跨越原始朗读范围的校对稿', async (t) => {
  const { q, command, hero, starts, save, assign } = await reviewCase(t);
  save(1, assign([starts[3]], hero));
  const { lines } = save(2, { action: 'confirm' }, [voice.id]);
  const update = q.db.prepare(
    "UPDATE episodes SET preparation_json=json_set(preparation_json,'$.lines',json(?)) WHERE id=?"
  );
  for (const change of [
    { start: 0 },
    { start: 2 },
    { end: starts[1] + 1 },
    { end: lines[0].end - 1 },
    { issue: '待确认' },
  ]) {
    update.run(JSON.stringify([{ ...lines[0], ...change }, ...lines.slice(1)]), command.episodeId);
    assert.throws(() => readProductionInput(q.db, { ...command, reviewRev: 3 }, '', [voice.id]));
  }
});

test('制作清单 · 已验收克隆音色只可由绑定项目读取，不接受被替换的云端引用', async (t) => {
  const { q, command, hero, starts, save, assign } = await reviewCase(t);
  const scope = 'test-project';
  const id = 'clone:' + randomUUID();
  const record = {
    id,
    scope,
    stage: 'saved',
    profile: { ...voice, name: '夜风' },
    consentAt: Date.now(),
    fileId: 'file-v-test-clone',
  };
  const audio = (byte) => ({ bytes: new Uint8Array([byte]).buffer, type: 'audio/wav' });
  q.clone({ op: 'write', record, source: audio(1), sample: audio(2) });
  q.save({ kind: 'narrator', id: q.id, voiceId: id }, undefined, undefined, scope);
  save(1, assign([starts[3]], hero));
  q.save({ ...command, reviewRev: 2, edit: { action: 'confirm' } }, undefined, [voice.id], scope);
  const target = { ...command, reviewRev: 3 };
  const read = (project) => readProductionInput(q.db, target, project, [voice.id]);
  assert.equal(read(scope).cast[0].reference, 'file://file-v-test-clone');
  const plan = previewProduction(q.db, target, scope, [voice.id]);
  assert.deepEqual(plan.cast[0], { id: '@narrator', name: '旁白', voiceId: id, voiceName: '夜风', source: 'clone' });
  assert.equal(plan.segments[0].slots['@narrator'], 1);
  assert.equal(plan.segments[0].slots[hero], 2);
  assert.doesNotMatch(JSON.stringify(plan), /file-v-test-clone|file:\/\/|test-project/);
  assert.throws(() => read('other-project'), /音色/);
  q.db.prepare("UPDATE voice_versions SET file_id='file-v-replaced' WHERE voice_id=?").run(id);
  assert.throws(() => read(scope), /音色/);
});

test('制作清单 · 旧版模拟完成恢复为待制作，保留已确认分句且只允许跳过空白', (t) => {
  const q = setup(t);
  const { episodeId } = q.create('甲。\r\n乙。');
  q.save({ kind: 'narrator', id: q.id, voiceId: voice.id }, voice);
  const version = q.db.prepare('SELECT narrator_version_id FROM dramas WHERE id=?').get(q.id).narrator_version_id;
  const prepared = {
    demoDone: 1,
    voices: JSON.stringify([['@narrator', version]]),
    lines: [
      { start: 0, end: 2, speaker: '@narrator' },
      { start: 4, end: 6, speaker: '@narrator' },
    ],
  };
  const update = q.db.prepare('UPDATE episodes SET preparation_json=? WHERE id=?');
  update.run(JSON.stringify(prepared), episodeId);
  const target = { id: q.id, episodeId, sourceRev: 1, scriptRev: 0, reviewRev: 0 };
  const read = () => readProductionInput(q.db, target, '', [voice.id]);
  assert.equal(previewProduction(q.db, target, '', [voice.id]).segments[0].action, 'record');
  assert.deepEqual(
    read().lines.map((line) => line.text),
    ['甲。', '乙。']
  );
  const edit = (reviewRev, edit) => q.save({ ...target, kind: 'review', reviewRev, edit }, undefined, [voice.id]);
  edit(0, { action: 'open' });
  edit(1, { action: 'delete', starts: [0] });
  edit(2, { action: 'confirm' });
  const revised = readProductionInput(q.db, { ...target, reviewRev: 3 }, '', [voice.id]);
  assert.deepEqual(
    revised.lines.map((line) => line.text),
    ['乙。']
  );
  prepared.lines.pop();
  update.run(JSON.stringify(prepared), episodeId);
  assert.throws(read, /范围/);
});
