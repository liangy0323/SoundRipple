import { expect, it } from '@rstest/core';
import { createPinia } from 'pinia';
import { createSSRApp, nextTick } from 'vue';
import { decodeManuscript } from '@/components/business/work-dialog/manuscript-upload/read-text';
import { createAppRouter } from '@/router';
import { useStudioStore } from '@/stores';
import { confirmChapters, detectHeadings, dramaCommand, paginateManuscript, readChapters } from '@/utils';
import { useChapterReview } from '@/views/chapter-review/composables/use-chapter-review';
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

it('优先读取 UTF-8 并去掉签名，兼容 GBK 和 GB18030 四字节字符，保留缩进和换行', () => {
  const text = '第一章\r\n　你好😀';
  for (const prefix of ['', '\uFEFF']) {
    expect(decodeManuscript(new TextEncoder().encode(prefix + text))).toBe(text);
  }
  const gbk = [0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2, 13, 10, 0xa1, 0xa1, 0xc4, 0xe3, 0xba, 0xc3];
  expect(decodeManuscript(new Uint8Array(gbk))).toBe('第一章\r\n　你好');
  expect(decodeManuscript(new Uint8Array([...gbk, 0x94, 0x39, 0xfc, 0x36]))).toBe(text);
});

it('拒绝截断编码、签名与正文不符的文件、含空字节或连续替换符的原稿', () => {
  for (const bytes of [[0x81], [0xef, 0xbb, 0xbf, 0xc4, 0xe3], [0xff, 0xfe, 0x41, 0], [65, 0, 66]]) {
    expect(decodeManuscript(new Uint8Array(bytes))).toBeUndefined();
  }
  expect(decodeManuscript(new TextEncoder().encode('正文\uFFFD\uFFFD\uFFFD'))).toBeUndefined();
});

it('长段分页不拆分换行和代理对，优先保留整行，拼回后与原稿完全相同', () => {
  for (const separator of ['\r\n', '😀']) {
    const text = '长'.repeat(5999) + separator + '句'.repeat(12500);
    const pages = paginateManuscript(text);
    expect(pages[1].startsWith(separator)).toBe(true);
    expect(pages.every((page) => page.length > 0 && page.length <= 6000)).toBe(true);
    expect(pages.join('')).toBe(text);
  }
  const line = '行'.repeat(5600) + '\r\n';
  expect(paginateManuscript(line + '次'.repeat(500))[0]).toBe(line);
});

it('未分章和超长章节都只渲染当前页，切换全文与章节后回到第一页', async () => {
  const body = '正文。'.repeat(5000) + '末页标记';
  const item = drama(manuscript('第一章\n' + body + '\n第二章\n尾章。'));
  const path = '/drama/sample/chapters';
  for (const sample of [drama(manuscript(body)), item]) {
    const html = await renderPage(path, [sample]);
    expect(html).toContain('下一页');
    expect(html).not.toContain('末页标记');
  }
  const pinia = createPinia();
  const router = createAppRouter();
  const app = createSSRApp({}).use(pinia).use(router);
  useStudioStore(pinia).dramas = [item];
  await router.push(path);
  const review = app.runWithContext(useChapterReview);
  review.page.value = 2;
  review.fullText.value = true;
  await nextTick();
  expect(review.page.value).toBe(1);
  expect(review.pages.value.join('')).toBe(item.manuscript?.text);
  review.page.value = 3;
  review.handleSelect(review.chapters.value[1].start);
  await nextTick();
  expect(review.page.value).toBe(1);
  expect(review.pages.value).toEqual(['尾章。']);
  expect(confirmChapters(item)?.episodes[0].script).toBe(body);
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

it('带卷名、标题标点及分隔线后的错字章号按原始位置分章', () => {
  expect(detectHeadings('第一章\n正文\n------------\n他紧张：“等等！”')).toEqual([0]);
  const titles = [
    '第一章：你是谁？',
    '剑中仙 第三千零四十章：再见！',
    '剑中仙 五百三十三章：归来！',
    '剑中仙 第一千五百六十八：来战！',
    '剑中仙 帝六百七十三章：月',
    '剑中仙 第两千一百二十一张：桥',
    '剑中仙 第凉气七百二十三章：夜',
    '番外篇：终！',
  ];
  const book = manuscript(
    titles.map((title) => '------------\r\n\r\n' + title + '\r\n第一章的故事结束了。').join('\r\n')
  );
  const parts = readChapters(book);
  expect(parts.map((c) => c.title)).toEqual(titles);
  expect(parts.every((c) => c.script === '第一章的故事结束了。')).toBe(true);
});

it('旧目录可手动补全，完整保留正文和已有标记，确认后锁定', async () => {
  const text =
    '第一章\r\n【奇书网】\r\n　灯亮了。\r\n手工标题\r\n  夜读书屋 敬请关注\r\n剑中仙 第二章：走！\r\n夜读书屋 敬请关注\r\n雨停了。';
  const book = { ...manuscript(text), headings: [0, text.indexOf('手工标题')] };
  const item = drama(book);
  const preview = await renderPage('/drama/sample/chapters', [item]);
  expect(preview).toContain('补全目录');
  expect(preview).not.toMatch(/清洗预览|复核疑似杂讯/);
  const pinia = createPinia();
  const router = createAppRouter();
  const app = createSSRApp({}).use(pinia).use(router);
  const studio = useStudioStore(pinia);
  studio.dramas = [item];
  await router.push('/drama/sample/chapters');
  const review = app.runWithContext(useChapterReview);
  expect(review.missing.value).toEqual([text.indexOf('剑中仙')]);
  await review.handleComplete();
  expect(review.missing.value).toEqual([]);
  expect(review.preview.value?.script).toBe('【奇书网】\r\n　灯亮了。');
  expect(review.chapters.value[1].title).toBe('手工标题');
  expect(review.chapters.value[2].script).toContain('敬请关注');
  const before = studio.dramas[0];
  const scripts = review.chapters.value.map((chapter) => chapter.script);
  review.fullText.value = true;
  expect(review.preview.value).toBeUndefined();
  expect(review.book.value?.text).toBe(text);
  await review.handleConfirm();
  const confirmed = studio.dramas[0];
  expect(confirmed.episodes.map((episode) => episode.script)).toEqual(scripts);
  expect(confirmed.manuscript?.text).toBe(text);
  expect(await dramaCommand(confirmed, before)).toEqual({
    kind: 'confirm',
    id: item.id,
    headings: confirmed.manuscript?.headings,
  });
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
