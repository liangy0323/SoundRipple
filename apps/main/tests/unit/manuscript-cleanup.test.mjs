import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { openDatabase } from '../../dist/infrastructure/database/connection.js';
import { readManuscriptInput } from '../../dist/infrastructure/database/manuscript.js';
import { readWorkspace } from '../../dist/infrastructure/database/snapshot.js';
import { saveWorkspace } from '../../dist/infrastructure/database/workspace.js';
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
    read: (patch = {}) => readManuscriptInput(db, { id, headings, total: 2, offset: 0, director, ...patch }),
    reopen: () => {
      db.close();
      db = openDatabase(root);
      return readWorkspace(db, root).dramas[0];
    },
  };
};

test('整本确认 · 默认清理站点水印、推广附言和分隔线，保留待定行、对白和完整原件', (t) => {
  const w = fixture(t);
  assert.deepEqual(w.read(), links);
  const { episodeIds } = w.confirm();
  const { manuscript, episodes } = w.reopen();
  assert.deepEqual(manuscript, { ...w.book, confirmed: true });
  assert.deepEqual(
    episodes.map(({ title, script }) => [title, script]),
    [
      ['第一章', ['  车站已经空了。', links[0], '“你说的求收藏是什么意思？”'].join('\r\n')],
      ['第二章', ['她翻开便条。', links[1], links[0]].join('\r\n')],
    ]
  );
  assert.deepEqual(w.confirm().episodeIds, episodeIds);
  assert.throws(() => w.read());
});

test('整本确认 · 编号按全书候选去重，从零开始。过期目录和无效编号不会部分落库', (t) => {
  const w = fixture(t);
  const other = [w.book.headings[0], story.indexOf('她翻开便条。')];
  assert.throws(() => w.confirm({ headings: other, approved: [0] }));
  for (const approved of [[-1], [0, 2], [1, 1], [0.5], ['0']]) assert.throws(() => w.confirm({ approved }));
  const pending = w.reopen();
  assert.deepEqual(pending.episodes, []);
  assert.deepEqual(pending.manuscript, { ...w.book, confirmed: false });

  w.confirm({ approved: [0] });
  const { episodes, manuscript } = w.reopen();
  assert.equal(manuscript.text, story);
  assert.deepEqual(
    episodes.map((item) => item.script),
    ['  车站已经空了。\r\n“你说的求收藏是什么意思？”', '她翻开便条。\r\n' + links[1]]
  );
});

test('整本确认 · 清洗后会变成空章时保留该章原文', (t) => {
  const w = fixture(t, '# 线索\n' + links[0] + '\n# 结尾\n车开了。');
  w.confirm({ approved: [0] });
  assert.deepEqual(
    w.reopen().episodes.map((item) => item.script),
    [links[0], '车开了。']
  );
});

test('整本复核 · 每批最多 40 条，模型只收到本批候选，旧目录和已确认的书不能再次发起', async (t) => {
  const candidates = Array.from({ length: 42 }, (_, i) => 'https://example.invalid/notice/' + i);
  const text = ['# 车站', '这里是不能发给模型的正文。', ...candidates, candidates[0]].join('\n');
  const w = fixture(t, text);
  const total = candidates.length;
  assert.deepEqual(w.read({ total }), candidates.slice(0, 40));
  const tail = w.read({ total, offset: 40 });
  assert.deepEqual(tail, candidates.slice(40));
  for (const patch of [
    { total: total - 1 },
    { headings: [text.indexOf('这里')] },
    { offset: -1 },
    { offset: 1 },
    { offset: 80 },
  ])
    assert.throws(() => w.read({ total, ...patch }));

  const removed = await reviewNoise(tail, async ({ user }) => {
    assert.deepEqual(JSON.parse(user), { candidates: tail.map((text, index) => ({ index, text })) });
    return '{"remove":[1]}';
  });
  assert.deepEqual(removed, [1]);
  w.confirm({ approved: removed.map((index) => 40 + index) });
  assert.throws(() => w.read({ total, offset: 40 }));
  assert.equal(
    w.reopen().episodes[0].script,
    ['这里是不能发给模型的正文。', ...candidates.slice(0, 41), candidates[0]].join('\n')
  );
});

test('整本复核 · 拒绝模型改稿、越界编号和非结构化结果，无效批次不发请求', async () => {
  for (const response of ['删除第一行', '{"remove":[2]}', '{"remove":[-1]}', '{"remove":[0],"text":"替换正文"}']) {
    await assert.rejects(
      reviewNoise(links, async () => response),
      /DIRECTOR_FORMAT/
    );
  }
  for (const batch of [[], Array(41).fill(links[0]), ['  '], ['字'.repeat(321)]]) {
    await assert.rejects(
      reviewNoise(batch, () => assert.fail('无效批次不应请求模型')),
      /DIRECTOR_LIMIT/
    );
  }
});
