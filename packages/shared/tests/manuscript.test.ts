import { expect, it } from '@rstest/core';
import { planManuscript } from '../src';

it('先按原始标题位置分章，再清除书站、时间字数戳、篇末推广附言和附带分隔线', () => {
  const text = [
    '书名😀',
    '第一章',
    '【奇书网】',
    '[奇书网]2012-5-13 10:41:35字数：11858',
    '　　晨雾中有人等车。',
    '　　（ps：老九的新书开了！求推荐求收藏！）',
    '------------',
    '',
    '# 第二章',
    '宝  書 網 ｗ Ｗ w . sample ⑹。ＣＯＭ',
    '寶  書   網  Ｗ  ω  Ｗ . Ｂ  ā  ο  s Η μ  ⑥ .  ℃ Ο   m',
    '本书由 XX 小说网免费整理下载，最新章节请访问 www.example.com',
    '  灯熄了。',
    '',
    '\t门开了。',
    '作者有话说：求月票！',
  ].join('\r\n');
  const headings = Object.freeze([text.indexOf('第一章'), text.indexOf('# 第二章')]);
  expect(planManuscript(text, headings)).toEqual({
    chapters: [
      { start: headings[0], script: '　　晨雾中有人等车。' },
      { start: headings[1], script: '  灯熄了。\r\n\r\n\t门开了。' },
    ],
    removed: 8,
    candidates: [],
  });
});

it('疑似推广先保留，候选以原顺序去重，同一批准编号仅移除相同候选，保留对白中的同名文本', () => {
  const text = 'A\n  夜读书屋 敬请关注 \n天亮了。\nwww.example.com\nB\n夜读书屋 敬请关注\n“夜读书屋 敬请关注”';
  const headings = [0, text.indexOf('B')];
  const before = planManuscript(text, headings);
  expect(before.candidates).toEqual(['夜读书屋 敬请关注', 'www.example.com']);
  expect(before.removed).toBe(0);
  expect(before.chapters[0].script).toBe('  夜读书屋 敬请关注 \n天亮了。\nwww.example.com');
  const after = planManuscript(text, headings, [0]);
  expect(after.candidates).toEqual(before.candidates);
  expect(after.removed).toBe(2);
  expect(after.chapters.map(({ script }) => script)).toEqual(['天亮了。\nwww.example.com', '“夜读书屋 敬请关注”']);
  for (const invalid of [[-1], [2], [0, 0], [0.5], [NaN], [Infinity]]) {
    expect(() => planManuscript(text, headings, invalid)).toThrow();
  }
});

it('保持普通正文、剧情内便条、对白、网址及段落缩进，不能看见 PS 就删除', () => {
  const script = [
    '本书由父亲留给我。',
    '请记住我们的誓言。',
    '门口贴了一张网址 www.example.com 的字条。',
    '他说：“请收藏本站 www.example.com。”',
    'PS：求推荐求收藏。',
    '   信末有一句话。',
    'PS：别忘了来车站接我。',
  ].join('\r');
  expect(planManuscript('章名\r' + script, [0])).toEqual({
    chapters: [{ start: 0, script }],
    removed: 0,
    candidates: [],
  });
});

it('篇末更新说明先复核，再按选择连同分隔线略过，普通请求和剧情地址保留', () => {
  const script = '请记住 www.example.com，这是救命的地址。\nPS：求推荐一位律师。';
  const note = '（P.S.：感谢各位读者，明天加更。）';
  const text = '第一章\n' + script + '\n第二章\n车来了。\n  ' + note + '\n----';
  const headings = [0, text.indexOf('第二章')];
  const preview = planManuscript(text, headings);
  expect(preview.candidates).toEqual([note]);
  expect(preview.removed).toBe(0);
  const confirmed = planManuscript(text, headings, [0]);
  expect(confirmed.candidates).toEqual([note]);
  expect(confirmed.removed).toBe(2);
  expect(confirmed.chapters.map(({ script }) => script)).toEqual([script, '车来了。']);
});

it('本地和候选清洗都不能清空原来有内容的章节，原本就缺正文的章节仍保留空状态', () => {
  const stamp = '[奇\x60书\x60网]2012-5-1310:40:07字数：8079';
  const text = 'A\n' + stamp + '\nB\n夜读书屋 敬请关注\nC\nD';
  const headings = [0, text.indexOf('B'), text.indexOf('C'), text.indexOf('D')];
  const plan = planManuscript(text, headings, [0]);
  expect(plan.removed).toBe(0);
  expect(plan.chapters.map(({ script }) => script)).toEqual([stamp, '夜读书屋 敬请关注', '', '']);
  expect(planManuscript(text, [])).toEqual({ chapters: [], removed: 0, candidates: [] });
  for (const invalid of [[-1], [2, 0], [0, 0], [0, 3], [text.length]]) {
    expect(() => planManuscript(text, invalid)).toThrow();
  }
});
