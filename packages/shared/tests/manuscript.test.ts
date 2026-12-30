import { expect, it } from '@rstest/core';
import { excludeSourceLines, planManuscript } from '../src';

it('保留重复行、原始格式、作者附言和章内分隔线，仅拆出标题和章间分隔线', () => {
  const body = '  【奇书网】\r\n------------\r\n正文。\r\n正文。\r\n（PS：求收藏！）';
  const text = '第一章\r\n' + body + '\r\n------------\r\n\r\n第二章\r\n' + body;
  const second = text.indexOf('第二章');
  expect(planManuscript(text, [0, second]).chapters).toEqual([
    { start: 0, script: body },
    { start: second, script: body },
  ]);
  expect(planManuscript(text, []).chapters).toEqual([]);
  for (const invalid of [[-1], [1], [second, 0], [0, 0], [text.length], [NaN]])
    expect(() => planManuscript(text, invalid)).toThrow();
});

it('手工核对单集只排除选中的位置，保留相同原句、缩进、空行和换行格式', () => {
  const source = '附言\r\n\r\n  正文\n附言\r结尾';
  expect(excludeSourceLines(source, [0, 3])).toBe('\r\n  正文\n结尾');
  expect(excludeSourceLines(source, [3])).toBe('附言\r\n\r\n  正文\n结尾');
  expect(excludeSourceLines(source, [0, 2, 3, 4])).toBe(source);
  expect(excludeSourceLines(source, [10])).toBe(source);
});

it('没有正文的章节保持为空，原本只有附言也保留', () => {
  const text = '第一章\n第二章\n求收藏！';
  expect(planManuscript(text, [0, 4]).chapters.map((chapter) => chapter.script)).toEqual(['', '求收藏！']);
});
