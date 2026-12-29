import { expect, it } from '@rstest/core';
import { confirmChapters, detectHeadings, readChapters } from '@/utils';
import type { BookManuscript, Drama } from '@/types';
import { renderPage } from './render-page';

const manuscript = (text: string, outline?: Map<number, number>): BookManuscript => ({
  file: new File([text], '原稿.txt'),
  text,
  headings: detectHeadings(text, outline),
  confirmed: false,
});

const drama = (book: BookManuscript): Drama => ({
  id: 'sample',
  dramaTitle: '纸上的春天',
  cover: 'door',
  edited: '刚刚编辑',
  episodes: [],
  characters: [],
  manuscript: book,
});

it('识别中英文独立章名，保留缩进、原始换行和重名章节的不同位置', () => {
  const book = manuscript(
    '第一卷 卷首\r\n序章\r\n序言内容。\r\n第一章 回信\r\n　灯亮了。\r\n\r\n第一章的故事结束了。\r\n第一章 回信\r\n第二封信。\r\nChapter IV\r\n结尾。'
  );
  const chapters = readChapters(book);
  expect(chapters.map((item) => item.title)).toEqual(['序章', '第一章 回信', '第一章 回信', 'Chapter IV']);
  expect(chapters[1].script).toBe('　灯亮了。\r\n\r\n第一章的故事结束了。');
  expect(chapters[2].start).toBe(book.text.lastIndexOf('第一章 回信'));
});

it('Markdown 以章节所在层级补充同级标题，跳过代码块、卷名和章内小标题', () => {
  const book = manuscript('# 书名\n## 第一卷\n## 第一章 启程\n### 车站\n~~~\n第二章 例子\n~~~\n## 回家\n完');
  expect(readChapters(book).map(({ title }) => title)).toEqual(['第一章 启程', '回家']);
  expect(book.text.startsWith('# 书名')).toBe(true);
});

it('没有章号时按 Word 段落的标题层级识别，单独的书名不生成剧集', () => {
  const text = '书名\n启程\n正文\n返乡\n结尾';
  const book = manuscript(
    text,
    new Map([
      [0, 1],
      [text.indexOf('启程'), 2],
      [text.indexOf('返乡'), 2],
    ])
  );
  expect(readChapters(book).map(({ title }) => title)).toEqual(['启程', '返乡']);
});

it('未找到标题、空章及仅有空白的末章不能创建剧集', () => {
  for (const text of ['只有正文。', '第一章\n第二章\n正文', '第一章\n正文\n第二章\n　 ']) {
    expect(confirmChapters(drama(manuscript(text)))).toBeUndefined();
  }
});

it('校正目录不改变原稿，长章保持一集，确认后追加到已有单集且不能重复生成', () => {
  const long = '窗外下着雨。'.repeat(10000);
  const book = manuscript('书名\n第一章\n' + long + '\n窗外\n雨停了。');
  const corrected = { ...book, headings: [...book.headings, book.text.lastIndexOf('窗外')] };
  const input = {
    ...drama(corrected),
    latestId: 'manual',
    episodes: [{ id: 'manual', episodeTitle: '第1集', script: '手动添加' }],
  };
  const result = confirmChapters(input)!;
  expect(result.latestId).toBe('manual');
  expect(result.episodes[0]).toBe(input.episodes[0]);
  expect(result.episodes.slice(1).map(({ episodeTitle, script }) => [episodeTitle, script])).toEqual([
    ['第2集 · 第一章', long],
    ['第3集 · 窗外', '雨停了。'],
  ]);
  expect(result.manuscript?.file).toBe(book.file);
  expect(result.manuscript?.text).toBe(book.text);
  expect(confirmChapters(result)).toBeUndefined();
  expect(input.episodes).toHaveLength(1);
});

it('确认页按作品标识展示，确认后只能回看，丢失作品时可以返回列表', async () => {
  const path = '/drama/sample/chapters';
  const item = drama(manuscript('第一章 纸飞机\n风吹过。'));
  const html = await renderPage(path, [item]);
  expect(html).toContain('补标章节');
  expect(html).toContain('确认生成 1 集');
  const locked = await renderPage(path, [confirmChapters(item)!]);
  expect(locked).toContain('风吹过。');
  expect(locked).not.toMatch(/补标章节|确认生成|取消标记/);
  expect(await renderPage(path)).toContain('找不到这份原稿');
});

it('章节内的节号留在原文中，只有节号的原稿仍可识别', () => {
  const book = manuscript(
    '## 第一章 启程\n### 第一节 车站\n小雨。\n### 第二节 月台\n列车驶来。\n## 第二章 回家\n天亮了。'
  );
  const chapters = readChapters(book);
  expect(chapters.map(({ title }) => title)).toEqual(['第一章 启程', '第二章 回家']);
  expect(chapters[0].script).toContain('### 第二节 月台');
  expect(detectHeadings('第一节 车站\n小雨。\n第二节 月台\n列车驶来。')).toHaveLength(2);
});
