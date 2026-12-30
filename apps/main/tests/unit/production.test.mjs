import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { compileProduction, ProductionError } from '../../dist/modules/production/index.js';

const role = (id, name, key = id, source = 'system') => ({
  id,
  name,
  source,
  version: 'v-' + key,
  voiceId: (source === 'system' ? 'ark:' : 'clone:') + key,
  voiceName: '声音' + key,
  reference: (source === 'system' ? 'speaker://' : 'file://file-v-') + key,
});
const line = (speaker, text, kind = 'dialogue') => ({ speaker, text, kind });

test('同一参考可以演多个角色，旁白、心声、群消息、便条均保留原文与身份', () => {
  const cast = [
    role('@narrator', '旁白', 'narrator'),
    role('a', '小简', 'common', 'clone'),
    role('b', '林姐', 'common', 'clone'),
    role('c', '路人'),
  ];
  const lines = [
    line('b', '说好：你一定来。', 'message'),
    line('a', '去哪？', 'thought'),
    line('@narrator', '车站。', 'note'),
    line('a', '去哪？'),
  ];
  const [part] = compileProduction(lines, cast);
  assert.deepEqual([part.start, part.end], [0, 4]);
  assert.deepEqual(part.references, ['speaker://narrator', 'file://file-v-common']);
  assert.deepEqual(part.slots, { '@narrator': 1, a: 2, b: 2 });
  const [mapping, , ...body] = part.text.split('\n');
  assert.equal(mapping, '中文多人有声剧，普通话。旁白使用@音频1，小简使用@音频2，林姐使用@音频2。');
  assert.deepEqual(body, [
    '林姐（群消息）：说好：你一定来。',
    '小简（心声）：去哪？',
    '旁白（便条）：车站。',
    '小简：去哪？',
  ]);
});

test('七个不同声音在问答前分段，段内编号可变，每句归属不变', () => {
  const cast = Array.from({ length: 7 }, (_, i) => role('p' + i, '演员' + i));
  const lines = [
    ...cast.map(({ id }, i) => line(id, ['一。', '二。', '三。', '四。', '五。', '有人吗？', '在。'][i])),
    line('p1', '再见。'),
  ];
  const parts = compileProduction(lines, cast);
  assert.deepEqual(
    parts.map(({ start, end }) => [start, end]),
    [
      [0, 5],
      [5, 8],
    ]
  );
  assert.equal(parts[0].slots.p1, 2);
  assert.equal(parts[1].slots.p1, 1);
  assert.deepEqual(parts[1].references, ['speaker://p1', 'speaker://p5', 'speaker://p6']);
  for (const part of parts) {
    assert.ok(part.references.length <= 6);
    for (const { speaker } of lines.slice(part.start, part.end))
      assert.equal(part.references[part.slots[speaker] - 1], 'speaker://' + speaker);
  }
  assert.equal(
    compileProduction(
      lines,
      cast.map(({ id, name }) => role(id, name, 'one'))
    ).length,
    1
  );
});

test('连续长稿按风险余量拆段，逐行覆盖，不重排或去重', () => {
  const lines = Array.from({ length: 1000 }, (_, i) => line('a', i + '，灯灭了。'));
  const parts = compileProduction(lines, [role('a', '小简')]);
  assert.ok(parts.length > 1);
  const rows = parts.flatMap(({ text }) => text.split('\n').slice(2));
  assert.deepEqual(
    rows,
    lines.map(({ text }) => '小简：' + text)
  );
});

test('长句单独成段且仅提示风险，跨行台词保留缩进与换行，并按原句归属补署名', () => {
  const long = '路灯。'.repeat(500);
  const speech = '甲。\r\n\r\n    乙。\n丙。';
  const lines = [line('a', '起。'), line('a', long), line('a', speech, 'thought')];
  const parts = compileProduction(lines, [role('a', '小简')]);
  assert.deepEqual(
    parts.map(({ start, end, longLine }) => [start, end, longLine]),
    [
      [0, 1, undefined],
      [1, 2, true],
      [2, 3, undefined],
    ]
  );
  assert.ok(parts[1].text.endsWith('小简：' + long));
  assert.ok(parts[2].text.endsWith('小简（心声）：甲。\r\n\r\n小简（心声）：    乙。\n小简（心声）：丙。'));
  assert.equal(lines[2].text, speech);
});

test('未标记类型的旧稿署名要求重新分析，正文自己的冒号保留', () => {
  const cast = [role('a', '小简')];
  const opening = { speaker: 'a', text: '十点：回家。' };
  assert.ok(compileProduction([opening], cast)[0].text.endsWith('小简：十点：回家。'));
  assert.throws(
    () => compileProduction([opening, { speaker: 'a', text: '小简：回家。' }], cast),
    (error) => error instanceof ProductionError && error.line === 2 && error.message.includes('重新分析')
  );
});

test('完整文本计入映射、规则、每行标签和换行，按字符计算，超出一字定位首个无法容纳的句子', () => {
  const first = [line('a', '好。')];
  const overhead = Array.from(compileProduction(first, [role('a', '简')])[0].text).length;
  const size = 1 + Math.floor((10_000 - overhead) / 2);
  const cast = [role('a', '简'.repeat(size))];
  const exact = [line('a', '好。' + '好'.repeat((10_000 - overhead) % 2))];
  const parts = compileProduction([...exact, line('a', '再')], cast);
  assert.equal(parts.length, 2);
  assert.equal(Array.from(parts[0].text).length, 10_000);
  assert.throws(
    () => compileProduction([...exact, line('a', exact[0].text + '😀')], cast),
    (error) => error instanceof ProductionError && error.line === 2
  );
});

test('超长、缺声、角色重名与冲突的版本不返回残缺清单，错误消息不泄露正文和引用', () => {
  const a = role('a', '小简');
  const b = role('b', '林姐');
  const first = line('a', '走。');
  for (const [second, cast] of [
    [line('b', '隐私原稿'.repeat(3000)), [a, b]],
    [line('b', '隐私原稿'), [a]],
    [line('b', '隐私原稿'), [a, { ...b, name: a.name }]],
    [line('b', '隐私原稿'), [a, { ...b, version: a.version }]],
    [line('b', '隐私原稿', '未知'), [a, b]],
    [line('b', '隐私原稿@音频3'), [a, b]],
  ]) {
    assert.throws(
      () => compileProduction([first, second], cast),
      (error) => {
        assert.ok(error instanceof ProductionError);
        assert.equal(error.line, 2);
        assert.doesNotMatch(error.message, /隐私原稿|speaker:|file:|小简|林姐/u);
        return true;
      }
    );
  }
});

// 按历史人工场景边界编译。只比较生成结果，不执行历史脚本、不写回样本。
test('本机《半间古屋》十段逐字对照编译输入、真实引用与 106 句的编号', (t) => {
  const root = process.env.SOUNDRIPPLE_BASELINE_DIR;
  if (!root) return t.skip('未指定本机样片目录');
  let segment = 0;
  try {
    const { rows, voices } = JSON.parse(readFileSync(join(root, '半间古屋-逐句对照.json'), 'utf8'));
    const cast = Object.entries(voices).map(([name, [, key]]) => role(name, name, key));
    const kinds = {
      叙述: 'narration',
      对白: 'dialogue',
      心声: 'thought',
      导航: 'broadcast',
      群消息: 'message',
      便条: 'note',
    };
    assert.equal(cast.length, 7);
    assert.equal(rows.length, 106);
    let covered = 0;
    for (segment = 1; segment <= 10; segment++) {
      const filename = String(segment).padStart(2, '0') + '.json';
      const { content } = JSON.parse(readFileSync(join(root, '请求', filename), 'utf8'));
      const lines = rows.filter((r) => r.segment === segment).map((r) => line(r.role, r.text, kinds[r.kind]));
      const parts = compileProduction(lines, cast);
      assert.equal(parts.length, 1);
      const [{ text, references, slots }] = parts;
      assert.ok(text === content[0].text);
      assert.deepEqual(
        references,
        content.slice(1).map((item) => item.audio_url.url)
      );
      for (const { speaker } of lines) {
        assert.equal(references[slots[speaker] - 1], 'speaker://' + voices[speaker][1]);
        if (covered < 4) assert.equal(slots[speaker], [1, 4, 2, 1][covered]);
        covered++;
      }
      if (segment === 7 || segment === 8) assert.equal(slots['宋慈'], segment === 7 ? 3 : 4);
    }
    assert.equal(covered, 106);
  } catch (error) {
    if (error.code === 'ENOENT') return t.skip('缺少本机样片资料');
    assert.fail('编译输入与本机样片不一致，请检查第 ' + segment + ' 段');
  }
});
