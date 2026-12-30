import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { analyzeBlock } from '../../dist/modules/director/index.js';

const person = (id, name) => ({ id, name, description: '' });
const row = (first, last, speaker = '旁白', kind = 'narration') => [first, last, kind, speaker];
const content = (parts) => parts.map(([, text]) => text).join('');
const block = (source, characters = [], offset = 0) => ({ source, offset, characters });
const reply = (lines) => JSON.stringify({ lines });
const replay = (input, draft, review = draft) => {
  const responses = [reply(draft), reply(review)];
  return analyzeBlock(input, async () => responses.shift());
};

// 分别核对原文覆盖与发声内容。重复句也按位置核对，不能只比较总字数。
const verify = ({ source, offset }, { lines, end }) => {
  const ranges = lines.flatMap((line) => [line, ...(line.excluded ?? [])]).sort((a, b) => a.start - b.start);
  let pos = offset;
  for (const range of ranges) {
    assert.equal(range.start, pos);
    assert.ok(range.end > pos);
    pos = range.end;
  }
  assert.equal(pos, end);
  return lines.map((line) => source.slice(line.start, line.end));
};

test('《半间古屋》第 25 行，叫到老陈的是宋怀昭，动作归旁白，心声仍归宋怀昭', async () => {
  const text = ['喂？老陈？', '宋怀昭拿下手机瞄了眼，一格信号都没了，心里犯嘀咕，', '好端端的怎么没信号了。'];
  const input = block('“' + text[0] + '”' + text[1] + text[2], [person('song', '宋怀昭'), person('chen', '老陈')]);
  const answers = [row(1, 2, '宋怀昭', 'dialogue'), row(3, 5), row(6, 6, '宋怀昭', 'thought')];
  const result = await replay(input, answers);
  assert.deepEqual(verify(input, result), text);
  assert.deepEqual(
    result.lines.map(({ speaker, kind }) => [speaker, kind]),
    [
      ['song', 'dialogue'],
      ['@narrator', 'narration'],
      ['song', 'thought'],
    ]
  );
  const changed = await replay(input, answers, [
    row(1, 2, '老陈', 'dialogue'),
    answers[1],
    row(6, 6, '宋怀昭', 'dialogue'),
  ]);
  for (const i of [0, 2]) {
    assert.equal(changed.lines[i].speaker, '');
    assert.equal(changed.lines[i].suggestion, 'song');
    assert.ok(changed.lines[i].issue);
  }
  assert.equal(changed.lines[1].speaker, '@narrator');
});

test('两轮都把「心想，」分入心声时，提示核对分界，保留原文、分句和说话人', async () => {
  const action = '他按住耳机，';
  const thought = '千万别再停电了。';
  const input = block(action + '心想，' + thought, [person('lin', '林安')]);
  const wrong = await replay(input, [row(1, 1), row(2, 3, '林安', 'thought')]);
  assert.deepEqual(verify(input, wrong), [action, '心想，' + thought]);
  assert.equal(wrong.lines[0].issue, undefined);
  assert.equal(wrong.lines[1].speaker, 'lin');
  assert.equal(wrong.lines[1].kind, 'thought');
  assert.match(wrong.lines[1].issue, /引导语/u);

  const correct = await replay(input, [row(1, 2), row(3, 3, '林安', 'thought')]);
  assert.deepEqual(verify(input, correct), [action + '心想，', thought]);
  assert.ok(correct.lines.every((line) => !line.issue));
});

test('心声核对只提示句首明确的引导语，保留普通词语和对白', async () => {
  const input = block('心里犯嘀咕：到底是谁？\n心想事成才好。\n我想，这回没事了。\n他心想，你会来的。', [
    person('lin', '林安'),
  ]);
  const result = await replay(input, [
    row(1, 2, '林安', 'thought'),
    row(3, 3, '林安', 'thought'),
    row(4, 5, '林安', 'thought'),
    row(6, 7, '林安', 'dialogue'),
  ]);
  assert.match(result.lines[0].issue, /引导语/u);
  assert.ok(result.lines.slice(1).every((line) => !line.issue));
});

test('保留中间的引号、括号、冒号和重复句，标记行首署名、对白引号和 CRLF', async () => {
  const input = block('　季宁：“等等！”\r\n\r\n林安:「等等！」\n纸上有“人”字（倒写）：\r\n“勿动。”  ', [
    person('ji', '季宁'),
    person('lin', '林安'),
  ]);
  const result = await replay(input, [
    row(1, 2, '季宁', 'dialogue'),
    row(3, 4, '林安', 'dialogue'),
    row(5, 7),
    row(8, 8, '旁白', 'note'),
  ]);
  assert.deepEqual(verify(input, result), ['等等！', '等等！', '纸上有“人”字（倒写）：', '勿动。']);
  assert.deepEqual(
    result.lines.map((line) => line.speaker),
    ['ji', 'lin', '@narrator', '@narrator']
  );
  const gaps = result.lines.flatMap((line) => line.excluded);
  assert.equal(gaps.filter((item) => item.reason === 'label').length, 2);
  assert.equal(gaps.filter((item) => item.reason === 'quote').length, 6);
  assert.equal(result.end, input.source.length);
});

test('群消息、播报和连续引语分别识别。无角色、重名或说话人不明要留待确认', async () => {
  const input = block('“我到了。”“到站提醒。”\n“谁？”“请上车！”', [person('a', '阿雨'), person('b', '阿雨')]);
  const result = await replay(input, [
    row(1, 1, '阿雨', 'message'),
    row(2, 2, '车载广播', 'broadcast'),
    [3, 3, 'dialogue', '', '缺少署名'],
    row(4, 4, '旁白', 'dialogue'),
  ]);
  assert.deepEqual(verify(input, result), ['我到了。', '到站提醒。', '谁？', '请上车！']);
  assert.ok(result.lines.every((line) => line.issue && !line.speaker));
  assert.equal(result.lines[0].candidate, '阿雨');
  assert.equal(result.lines[1].candidate, '车载广播');
  assert.equal(result.lines[2].issue, '缺少署名');
});

test('复核独立读取原文，没有初判答案。同人同类的分句边界可以不同', async () => {
  const requests = [];
  const input = block('门开了。风停了。', [person('private-id', '阿雨')]);
  const { promise, resolve } = Promise.withResolvers();
  const pending = analyzeBlock(input, async (messages) => {
    requests.push(messages);
    return requests.length === 1 ? promise : reply([row(1, 1), row(2, 2)]);
  });
  assert.equal(requests.length, 2);
  resolve(reply([row(1, 2)]));
  const result = await pending;
  assert.notEqual(requests[0].system, requests[1].system);
  assert.deepEqual(JSON.parse(requests[1].user), {
    source: [
      [1, '门开了。'],
      [2, '风停了。'],
    ],
    before: '',
    after: '',
    characters: [{ name: '阿雨', description: '' }],
  });
  assert.deepEqual(verify(input, result), [input.source]);
  assert.equal(result.lines[0].issue, undefined);
});

test('两份标注都必须覆盖全部编号。漏项、重复、颠倒、越界、截断和返回正文均不能提交', async () => {
  const input = block('他说：等！等！');
  const valid = reply([row(1, 1), row(2, 3, '林安', 'dialogue')]);
  const invalid = [
    reply([row(1, 2)]),
    reply([row(1, 1), row(3, 3)]),
    reply([row(1, 2), row(2, 3)]),
    reply([row(2, 3), row(1, 1)]),
    reply([row(1, 3), row(4, 3)]),
    reply([row(1, 4)]),
  ];
  const malformed = [
    reply([{ text: input.source, speaker: '旁白', kind: 'narration' }]),
    reply([row(1, 3, '旁白', 'other')]),
    reply([[1, 3, 'dialogue', '甲', '', '正文']]),
    reply([]),
    '{"lines":[{"text":"私人稿件"',
  ];
  for (const bad of [...invalid, ...malformed]) {
    for (const responses of [
      [bad, valid],
      [valid, bad],
    ]) {
      await assert.rejects(
        analyzeBlock(input, async () => responses.shift()),
        { message: invalid.includes(bad) ? 'DIRECTOR_COVERAGE' : 'DIRECTOR_FORMAT' }
      );
    }
  }
});

test('引号内分成多句时不朗读外层引号，行首引导语和末尾分隔线不丢字', async () => {
  const input = block('他说：“等！等！”\r\n\r\n------------');
  const result = await replay(input, [
    row(1, 1),
    row(2, 2, '小林', 'dialogue'),
    row(3, 3, '小林', 'dialogue'),
    row(4, 4),
  ]);
  assert.deepEqual(verify(input, result), ['他说：', '等！', '等！', '------------']);
  assert.equal(result.end, input.source.length);
  const untrusted = await replay(input, [row(1, 3, '他说', 'dialogue'), row(4, 4)]);
  assert.ok(verify(input, untrusted)[0].startsWith('他说：'));
});

test('空引号、引号独占一行及署名分界不一致只标记疑点，不影响后面的正文', async () => {
  const input = block('“  ”\r\n“\r\n你好。\r\n”\r\n许川：到了。');
  const lines = Array.from({ length: 6 }, (_, index) => row(index + 1, index + 1, '许川', 'dialogue'));
  const result = await replay(input, lines, [...lines.slice(0, 4), row(5, 6, '许川', 'dialogue')]);
  assert.deepEqual(verify(input, result), ['“  ”', '“', '你好。', '”', '许川：', '到了。']);
  for (const i of [0, 1, 3]) assert.match(result.lines[i].issue, /引号/u);
  assert.match(result.lines[4].issue, /署名/u);
  assert.equal(result.end, input.source.length);
});

test('分块从全稿位置恢复。前后语境只读，不切开表情、CRLF 或能放进下一块的引语', async () => {
  const quote = '“' + '不要开门，'.repeat(30) + '”';
  const source =
    '门'.repeat(1760) + quote + '\r\n' + '😀'.repeat(1020) + '灯'.repeat(959) + '\r\n' + '脚步声。' + ' '.repeat(3000);
  let offset = 0;
  const read = [];
  while (offset < source.length) {
    const input = block(source, [], offset);
    const result = await analyzeBlock(input, async ({ user }) => {
      const request = JSON.parse(user);
      assert.ok(request.before.length <= 181 && request.after.length <= 181);
      const part = content(request.source);
      assert.ok(part.length <= 1800 && part.trim());
      assert.ok(request.before.isWellFormed() && part.isWellFormed() && request.after.isWellFormed());
      if (!part.startsWith(quote)) return reply([row(1, request.source.length)]);
      const last = request.source.findIndex(([, text]) => text.includes('”')) + 1;
      return reply([
        row(1, last, '小宁', 'dialogue'),
        ...(last < request.source.length ? [row(last + 1, request.source.length)] : []),
      ]);
    });
    read.push(...verify(input, result));
    assert.ok(result.end > offset);
    assert.notEqual(source.slice(result.end - 1, result.end + 1), '\r\n');
    offset = result.end;
  }
  assert.equal(read[1], quote.slice(1, -1));
  assert.equal(read.join(''), source.trim().replace(/[“”\r\n]/gu, ''));
});

test('高密度短句按自然段缩短本次范围，重叠的下文不提前写入', async () => {
  const source = '风。\r\n'.repeat(200);
  const input = block(source);
  const result = await analyzeBlock(input, async ({ user }) => {
    const { source: parts, after } = JSON.parse(user);
    const part = content(parts);
    assert.ok(part.length < source.length && part.endsWith('\r\n') && after.startsWith('风。'));
    return reply([row(1, parts.length)]);
  });
  assert.equal(verify(input, result).join('\r\n') + '\r\n', source.slice(0, result.end));
});

test('模型失败不降级。无效起点、空白原稿或角色超预算时不外发', async () => {
  let calls = 0;
  const ask = async () => {
    calls++;
    throw new Error('DIRECTOR_NETWORK');
  };
  await assert.rejects(analyzeBlock(block('😀', [], 1), ask), { message: 'DIRECTOR_RESPONSE' });
  await assert.rejects(analyzeBlock(block('开门\r\n关门', [], 3), ask), { message: 'DIRECTOR_RESPONSE' });
  await assert.rejects(analyzeBlock(block(' \r\n '), ask), { message: 'DIRECTOR_RESPONSE' });
  await assert.rejects(analyzeBlock(block('门', [{ ...person('id', '甲'), description: '长'.repeat(6000) }]), ask), {
    message: 'DIRECTOR_LIMIT',
  });
  assert.equal(calls, 0);
  await assert.rejects(analyzeBlock(block('开门。'), ask), { message: 'DIRECTOR_NETWORK' });
  assert.equal(calls, 2);
});

// 只读创作者指定的历史资料。这里回放人工答案，验证文本和选声链路，不评价模型或录音。
test('本机《半间古屋》逐句标注回放与十段历史请求核对', async (t) => {
  const root = process.env.SOUNDRIPPLE_BASELINE_DIR;
  if (!root) return t.skip('未执行本机回放，未指定 SOUNDRIPPLE_BASELINE_DIR');
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const project = new URL('../../../../../', import.meta.url);
  let stage = '原稿与历史文件摘要';
  try {
    const source = readFileSync(
      process.env.SOUNDRIPPLE_BASELINE_SOURCE || new URL('stores/chapters/vol-01/001-半间古屋.txt', project),
      'utf8'
    );
    const fixed = readFileSync(
      process.env.SOUNDRIPPLE_BASELINE_FIXTURE || new URL('FoleyStage/docs/local-ark-audition.json', project),
      'utf8'
    );
    const { rows, voices, sourceSHA256 } = JSON.parse(readFileSync(join(root, '半间古屋-逐句对照.json'), 'utf8'));
    assert.equal(sha(source), '8d8fdf0ab8ebd46703f6ca8e94463d64c479c18437c4a5b039fd0ea67a0ee1d5');
    assert.equal(sha(fixed), 'adcbed5413758a53d8a772b14bd2bdc60b8b47a30abd414cb7386f775918d39b');
    assert.ok(sha(source) === sourceSHA256);
    const scenes = JSON.parse(fixed);
    const roles = Object.keys(voices);
    const characters = roles.filter((name) => name !== '旁白').map((name, i) => person('r' + i, name));
    const kinds = {
      叙述: 'narration',
      对白: 'dialogue',
      心声: 'thought',
      导航: 'broadcast',
      群消息: 'message',
      便条: 'note',
    };
    assert.equal(roles.length, 7);
    assert.equal(rows.length, 106);
    assert.equal(
      rows.reduce((total, r) => total + r.text.length, 0),
      3107
    );

    // 这篇原稿第一行为章名。切块与后续录音的十个场景相互独立。
    let offset = source.indexOf('\n') + 1;
    const script = [];
    while (offset < source.length) {
      stage = '原稿位置 ' + offset + ' 的分块';
      const input = block(source, characters, offset);
      const result = await analyzeBlock(input, async ({ user }) => {
        // 用人工标注的逐句边界构造编号回答，录制输入仍逐字对照原来的十份请求。
        const parts = JSON.parse(user).source;
        const part = content(parts);
        const first = source.slice(0, source.indexOf(part, offset)).split('\n').length;
        const last = first + part.trimEnd().split('\n').length - 1;
        let next = 1;
        return reply(
          rows
            .filter((r) => r.sourceLine >= first && r.sourceLine <= last)
            .map((r) => {
              const start = next;
              let text = '';
              while (next <= parts.length && !text.includes(r.text)) text += parts[next++ - 1][1];
              assert.ok(text.includes(r.text));
              return row(start, next - 1, r.role, kinds[r.kind]);
            })
        );
      });
      verify(input, result);
      script.push(...result.lines);
      offset = result.end;
    }
    assert.equal(script.length, 106);
    const requests = [];
    let ordinal = 0;
    for (const [i, scene] of scenes.entries()) {
      const num = String(i + 1).padStart(2, '0');
      stage = '第 ' + num + ' 段请求';
      const request = JSON.parse(readFileSync(join(root, '请求', num + '.json'), 'utf8'));
      requests.push(request);
      const lines = rows.filter((r) => r.segment === i + 1);
      const cast = roles.filter((name) => lines.some((r) => r.role === name));
      const [mapping, , ...body] = scene.text.split('\n');
      assert.ok(scene.text === readFileSync(join(root, '火山输入', num + '-' + scene.title + '.txt'), 'utf8'));
      assert.ok(scene.text === request.content[0].text);
      assert.ok(
        mapping === '中文多人有声剧，普通话。' + cast.map((name, n) => name + '使用@音频' + (n + 1)).join('，') + '。'
      );
      assert.equal(cast.length, scene.speakers.length);
      assert.equal(body.length, lines.length);
      for (const [j, r] of lines.entries()) {
        stage = '第 ' + num + ' 段第 ' + (j + 1) + ' 条';
        assert.equal(r.id, ++ordinal);
        const line = script[r.id - 1];
        const slot = cast.indexOf(r.role) + 1;
        if (r.id <= 4) assert.equal(slot, [1, 4, 2, 1][r.id - 1]);
        if (r.role === '宋慈' && (r.segment === 7 || r.segment === 8)) assert.equal(slot, r.segment === 7 ? 3 : 4);
        const label = ['心声', '群消息', '便条'].includes(r.kind) ? '（' + r.kind + '）' : '';
        assert.ok(line.kind === kinds[r.kind] && source.slice(0, line.start).split('\n').length === r.sourceLine);
        assert.ok(line.speaker === (r.role === '旁白' ? '@narrator' : characters.find((c) => c.name === r.role)?.id));
        assert.ok(body[j] === r.role + label + '：' + source.slice(line.start, line.end));
        assert.ok(scene.speakers[slot - 1] === voices[r.role][1]);
        assert.ok(request.content[slot].audio_url.url === 'speaker://' + scene.speakers[slot - 1]);
      }
    }
    stage = '十段请求数组摘要';
    assert.equal(sha(JSON.stringify(requests)), '07982b7676004cd4e654f7bc4b15012bf0de6a213f057cb7aac15c93ba01227b');
  } catch (error) {
    if (error.code === 'ENOENT') return t.skip('未执行完整回放，缺少本机材料（' + stage + '）');
    // 文件路径、断言原文和 JSON 解析异常均不进入测试报告。
    assert.fail('历史回放不一致，请核对' + stage);
  }
});
