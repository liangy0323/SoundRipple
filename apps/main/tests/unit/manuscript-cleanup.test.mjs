import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { openDatabase } from '../../dist/infrastructure/database/connection.js';
import { readManuscriptInput } from '../../dist/infrastructure/database/manuscript.js';
import { readWorkspace } from '../../dist/infrastructure/database/snapshot.js';
import { saveWorkspace } from '../../dist/infrastructure/database/workspace.js';
import { isWorkspaceCommand } from '../../dist/infrastructure/database/validation.js';
import { reviewNoise } from '../../dist/modules/director/cleanup.js';

const director = { modelId: 'm', baseUrl: 'https://example.invalid', model: 'test' };
const links = ['https://example.invalid/source', 'https://example.invalid/story'];
const story = [
  '序言😀',
  '# 第一章',
  '[奇书网]2012-5-1310:40:07字数：8079',
  '  车站已经空了。',
  links[0],
  '“你说的求收藏是什么意思？”',
  '（PS：新书开了！求推荐求收藏！）',
  '------------',
  '# 第二章',
  '更多精彩请访问 https://example.invalid/books',
  '她翻开便条。',
  links[1],
  links[0],
].join('\r\n');

const fixture = (t, text = story) => {
  const root = mkdtempSync(join(tmpdir(), 'sr-manuscript-'));
  let db = openDatabase(root);
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const save = (command) => saveWorkspace(db, root, command, true);
  const headings = [...text.matchAll(/^# /gmu)].map((match) => match.index);
  const file = { bytes: new TextEncoder().encode(text).buffer, type: 'text/markdown' };
  const book = { name: '夜车.md', text, file, headings };
  const { id } = save({ kind: 'work', title: '夜车', cover: 'door', book });
  return {
    book,
    confirm: (patch = {}) => save({ kind: 'confirm', id, headings, ...patch }),
    read: (episodeId, sourceRev = 1) => readManuscriptInput(db, { id, episodeId, sourceRev, director }),
    edit: (episodeId, script) => save({ kind: 'source', id, episodeId, script }),
    reopen: () => {
      db.close();
      db = openDatabase(root);
      return readWorkspace(db, root).dramas[0];
    },
  };
};

test('整本确认 · 不清洗正文，只切分标题和章节间的分隔线', (t) => {
  const w = fixture(t);
  assert.equal(isWorkspaceCommand({ kind: 'confirm', id: 'book', headings: [0], approved: [0] }), false);
  const { episodeIds } = w.confirm();
  const { manuscript, episodes } = w.reopen();
  assert.deepEqual(manuscript, { ...w.book, confirmed: true });
  assert.deepEqual(
    episodes.map(({ script }) => script),
    [story.split('\r\n').slice(2, 7).join('\r\n'), story.split('\r\n').slice(9).join('\r\n')]
  );
  assert.deepEqual(w.confirm().episodeIds, episodeIds);
  assert.throws(() => w.read('不存在的剧集'));
  assert.throws(() => w.read(episodeIds[0], 2));
  w.edit(episodeIds[0], '改过的原稿\n\n附言');
  assert.throws(() => w.read(episodeIds[0]));
  assert.deepEqual(w.read(episodeIds[0], 2), ['改过的原稿', '', '附言']);
  assert.equal(w.reopen().manuscript.text, story);
});

test('单集提取 · 包含本集上下文，按原始行号返回建议，绝不自动修改', async (t) => {
  const w = fixture(t);
  const { episodeIds } = w.confirm();
  const source = w.read(episodeIds[0]);
  const result = await reviewNoise(source, async ({ user }) => {
    assert.deepEqual(
      JSON.parse(user).lines.map((x) => x.text),
      source
    );
    assert.ok(!user.includes('她翻开便条'));
    return '{"remove":[4,0,4]}';
  });
  assert.deepEqual(result, [0, 4]);
  assert.deepEqual(w.read(episodeIds[0]), source);
});

test('单集提取 · 拒绝越界、空行、全文删除和改写指令', async () => {
  for (const response of [
    '{"remove":[-1]}',
    '{"remove":[3]}',
    '{"remove":[1]}',
    '{"remove":[0,2]}',
    '{"remove":[0],"rewrite":"x"}',
    '无效',
  ]) {
    await assert.rejects(
      reviewNoise(['正文', '', '附言'], async () => response),
      /DIRECTOR_FORMAT/
    );
  }
  for (const lines of [[], [' '], ['文'.repeat(100001)]]) {
    await assert.rejects(
      reviewNoise(lines, () => assert.fail('不应请求模型')),
      /DIRECTOR_LIMIT/
    );
  }
});
