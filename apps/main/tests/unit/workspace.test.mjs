import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { schema } from '../../dist/infrastructure/database/schema.js';
import { versionTwo } from '../../dist/infrastructure/database/version-two.js';
import { isWorkspaceCommand } from '../../dist/infrastructure/database/validation.js';
import { openDatabase, transaction } from '../../dist/infrastructure/database/connection.js';
import { readWorkspace } from '../../dist/infrastructure/database/snapshot.js';
import { saveWorkspace, seedSamples } from '../../dist/infrastructure/database/workspace.js';

const temp = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'soundripple-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};

const fixture = (t) => {
  let db;
  t.after(() => db?.close());
  const root = temp(t);
  db = openDatabase(root);
  return {
    root,
    get db() {
      return db;
    },
    save: (command) => saveWorkspace(db, root, command, true),
    reopen: () => {
      db.close();
      db = openDatabase(root);
      return readWorkspace(db, root);
    },
  };
};

const file = (text, type = 'text/plain') => ({ bytes: new TextEncoder().encode(text).buffer, type });
const work = { kind: 'work', title: '同名作品', cover: 'door' };

test('建立二十二张表，拒绝接管未知库、新版库和结构损坏的库', (t) => {
  for (const sql of [
    'CREATE TABLE other(a TEXT)',
    'PRAGMA application_id=123',
    'PRAGMA user_version=7',
    'DROP INDEX character_name',
  ]) {
    const root = temp(t);
    const path = join(root, 'soundripple.sqlite');
    const db = sql.startsWith('CREATE') ? new DatabaseSync(path) : openDatabase(root);
    if (!sql.startsWith('CREATE')) {
      assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get().n, 22);
      assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    }
    db.exec(sql);
    db.close();
    const before = readFileSync(path);
    assert.throws(() => openDatabase(root));
    assert.deepEqual(readFileSync(path), before);
  }
});

test('重开后恢复原始文件及待确认目录，保留手动追加的单集和历史原稿', (t) => {
  const w = fixture(t);
  const cover = file('cover', 'image/png');
  const { id } = w.save({ ...work, cover });
  const text = '引言😀\r\n# 第一章\r\n  甲\r\n# 第一章\r\n乙';
  const headings = [text.indexOf('#'), text.lastIndexOf('#')];
  const book = { name: '稿件.md', file: file(text), text, headings: headings.slice(0, 1) };
  w.save({ ...work, id, cover, book });
  w.save({ kind: 'outline', id, previous: book.headings, headings });
  assert.throws(() => w.save({ kind: 'outline', id, previous: book.headings, headings: [] }));
  const first = w.reopen().dramas[0];
  assert.deepEqual(first.cover, cover);
  assert.deepEqual(first.manuscript, { ...book, headings, confirmed: false });
  const single = w.save({ ...work, id, cover, episode: { title: '单集', script: '手动', file: file('手动') } });
  const confirm = { kind: 'confirm', id, headings };
  const result = w.save(confirm);
  assert.deepEqual(w.save(confirm).episodeIds, result.episodeIds);
  assert.throws(() => w.save({ kind: 'outline', id, previous: headings, headings: [] }));
  assert.throws(() => w.save({ ...work, id, book }));
  assert.equal(w.reopen().dramas[0].latestId, single.episodeIds[0]);
  const episodeId = result.episodeIds[1];
  const edit = { kind: 'source', id, episodeId, script: '调整' };
  w.save(edit);
  assert.equal(w.save(edit).day, undefined);
  const {
    dramas: [saved],
    activity,
  } = w.reopen();
  assert.deepEqual(
    saved.episodes.map((row) => row.script),
    ['手动', '  甲', '调整']
  );
  assert.equal(saved.latestId, episodeId);
  assert.equal(saved.manuscript.confirmed, true);
  assert.equal(saved.manuscript.text, text);
  assert.equal(
    Object.values(activity).reduce((a, b) => a + b),
    6
  );
  assert.deepEqual(
    w.db
      .prepare('SELECT origin FROM episode_sources ORDER BY rowid')
      .all()
      .map((r) => r.origin),
    ['file', 'chapter', 'chapter', 'edit']
  );
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM assets').get().n, 3);
  assert.deepEqual(w.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('同名作品隔离、角色必选音色、复用与换声版本锁定、归档不删除共享资料', (t) => {
  const w = fixture(t);
  const { id } = w.save(work);
  const other = w.save({ ...work, episode: { title: '', script: '另一部' } });
  const character = { name: '小林', voiceId: 'v', role: 'lead', description: '' };
  const action = { kind: 'character', id, character };
  assert.throws(() => w.save(action));
  const sample = { id: 'v', source: 'system', name: '声音', age: '青年', gender: '男', style: '轻柔' };
  seedSamples(w.db, [sample]);
  assert.throws(() => saveWorkspace(w.db, w.root, action));
  const { characterId } = w.save(action);
  w.save({ ...action, character: { ...character, name: '小周' } });
  w.save({ kind: 'narrator', id, voiceId: 'v' });
  assert.throws(() => w.save(action));
  assert.throws(() => w.save({ ...action, id: other.id, character: { ...character, id: characterId } }));
  assert.throws(() => w.save({ kind: 'source', id, episodeId: other.episodeIds[0], script: '越界' }));
  w.db.exec(`INSERT INTO voice_versions(id,voice_id,origin,revision,provider,scope_key,model,state,created_at)
    VALUES('v2','v','system',2,'local','development','','preview',2)`);
  w.save({ ...action, character: { ...character, id: characterId, description: '新简介' } });
  assert.notEqual(w.db.prepare('SELECT voice_version_id AS v FROM characters WHERE id=?').get(characterId).v, 'v2');
  const drama = w.reopen().dramas.find((row) => row.id === id);
  assert.equal(drama.narratorVoiceId, 'v');
  assert.deepEqual(
    drama.characters.map((row) => row.voiceId),
    ['v', 'v']
  );
  w.save({ kind: 'archive', id });
  assert.throws(() => w.save({ ...work, id }));
  const snapshot = w.reopen();
  assert.deepEqual(
    snapshot.dramas.map((row) => row.id),
    [other.id]
  );
  assert.deepEqual(
    snapshot.voices.map((row) => ({ ...row })),
    [sample]
  );
});

test('空章节与提交时外键失败均完整回滚，后续仍能继续写入', (t) => {
  const w = fixture(t);
  const text = 'A\n正文\nB\n';
  const headings = [0, text.indexOf('B')];
  const { id } = w.save({ ...work, book: { name: 'a.txt', file: file(text), text, headings } });
  assert.throws(() => w.save({ kind: 'confirm', id, headings }));
  assert.throws(() =>
    transaction(w.db, () =>
      w.db.prepare("INSERT INTO episodes(id,drama_id,number,created_at) VALUES('broken',?,1,1)").run(id)
    )
  );
  assert.equal(w.db.isTransaction, false);
  const drama = w.reopen().dramas[0];
  assert.equal(drama.manuscript.confirmed, false);
  assert.deepEqual(drama.episodes, []);
  w.save({ ...work, id, episode: { title: '', script: '继续' } });
  assert.equal(w.reopen().dramas[0].episodes.length, 1);
});

test('封面同长损坏、原稿附件缺失时只隔离受影响作品，恢复原件后按原标识和目录继续', (t) => {
  const w = fixture(t);
  const text = '第一章\n原始正文';
  const book = { name: '原稿 测试.txt', file: file(text), text, headings: [0] };
  const cover = file('图片', 'image/png');
  const { id } = w.save({ ...work, cover, book });
  const other = w.save({ ...work, episode: { title: '单集', script: '未受影响' } });
  const { cover_id: image } = w.db.prepare('SELECT cover_id FROM dramas WHERE id=?').get(id);
  const { file_id: manuscript } = w.db.prepare('SELECT file_id FROM manuscripts WHERE drama_id=?').get(id);
  const asset = (key) => join(w.root, 'assets', key);
  writeFileSync(asset(image), '损坏');
  rmSync(asset(manuscript));
  const result = w.reopen();
  assert.deepEqual(result.unavailable, [
    {
      id,
      dramaTitle: work.title,
      issues: [
        { label: '作品封面', key: image, reason: 'damaged' },
        { label: '原稿「原稿 测试.txt」', key: manuscript, reason: 'missing' },
      ],
    },
  ]);
  assert.deepEqual(
    result.dramas.map((row) => row.id),
    [other.id]
  );
  assert.equal(result.dramas[0].episodes[0].script, '未受影响');
  assert.equal(readFileSync(asset(image), 'utf8'), '损坏');
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM dramas').get().n, 2);
  writeFileSync(asset(image), '图片');
  assert.deepEqual(readWorkspace(w.db, w.root, id).unavailable[0].issues, [result.unavailable[0].issues[1]]);
  writeFileSync(asset(manuscript), text);
  const restored = readWorkspace(w.db, w.root, id);
  assert.equal(restored.unavailable, undefined);
  assert.deepEqual(
    restored.dramas.map((row) => row.id),
    [id]
  );
  assert.deepEqual(restored.dramas[0].cover, cover);
  assert.deepEqual(restored.dramas[0].manuscript, { ...book, confirmed: false });
  assert.deepEqual(w.reopen().activity, result.activity);
});

test('单个附件索引异常不读取任意路径，也不向界面转发不可信路径', (t) => {
  const w = fixture(t);
  w.save({ ...work, cover: file('图片', 'image/png') });
  const other = w.save(work);
  w.db.exec("UPDATE assets SET path_key='../unknown'");
  const result = w.reopen();
  assert.deepEqual(
    result.dramas.map((row) => row.id),
    [other.id]
  );
  assert.deepEqual(result.unavailable[0].issues, [{ label: '作品封面', reason: 'invalid' }]);
});

test('拒绝任意文件路径、无音色角色和无效命令', () => {
  assert.equal(isWorkspaceCommand(work), true);
  assert.equal(isWorkspaceCommand({ ...work, cover: '../outside.png' }), false);
  assert.equal(
    isWorkspaceCommand({ ...work, book: { name: 'x.md', text: '正文', headings: [], file: { path: 'example' } } }),
    false
  );
  assert.equal(
    isWorkspaceCommand({ kind: 'character', id: 'x', character: { name: '甲', description: '', role: 'lead' } }),
    false
  );
  assert.equal(isWorkspaceCommand({ kind: 'sql', id: 'x' }), false);
});

test('从版本二升级时先备份，已有作品保留，音色注册表为空', (t) => {
  const root = temp(t);
  const old = new DatabaseSync(join(root, 'soundripple.sqlite'));
  old.exec(schema + versionTwo);
  const { id } = saveWorkspace(old, root, work, true);
  old.close();
  const db = openDatabase(root, true);
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 6);
    assert.equal(readWorkspace(db, root).dramas[0].id, id);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM voice_clones').get().n, 0);
    const [backup] = readdirSync(join(root, 'backups'));
    assert.match(backup, /^v2-/);
  } finally {
    db.close();
  }
});
