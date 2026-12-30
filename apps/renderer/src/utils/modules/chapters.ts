import type { BookChapter, BookManuscript, Drama } from '@/types';
import { planManuscript } from '@soundripple/shared';

const PREVIEW_PAGE_SIZE = 6000;

/**
 * 限制单次排版量。优先在页尾附近换行，超长段落也不拆开 CRLF 或代理对。
 * 分页仅用于阅读，拼接各页可还原原文，不参与分章和生成剧集。
 */
export const paginateManuscript = (text: string): string[] => {
  const pages: string[] = [];
  let start = 0;
  while (text.length - start > PREVIEW_PAGE_SIZE) {
    let end = start + PREVIEW_PAGE_SIZE;
    const tail = text.slice(end - 1000, end);
    const newline = Math.max(tail.lastIndexOf('\n'), tail.lastIndexOf('\r'));
    if (newline >= 0) end -= tail.length - newline - 1;
    if ((text[end - 1] === '\r' && text[end] === '\n') || /[\uD800-\uDBFF]/u.test(text[end - 1])) end--;
    pages.push(text.slice(start, end));
    start = end;
  }
  pages.push(text.slice(start));
  return pages;
};

const chapterPattern =
  /^(?:第[ \t\u3000]*[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾\d０-９]+[ \t\u3000]*[章回話话]|(?:序章|序言|楔子|引子|前言|尾声|终章|后记|番外)(?=$|[\s：:·（(一二三四五六七八九十\d])|chapter\s+(?:\d+|[ivxlcdm]+)\b)/iu;
// 正常章号允许卷名和标题末标点。仅在独立分隔线之后放宽对错字、漏字章号的识别。
const titledChapter =
  /^(?:[\p{L}\p{N}·]{1,20}\s+)?(?:第[零〇一二三四五六七八九十百千万两\d０-９]+[章回話话]|番外篇)(?=$|[\s：:])/u;
const dividedChapter =
  /^(?:[\p{L}\p{N}·]{1,20}\s+)?(?:[第帝]?(?=[\p{Script=Han}]{0,14}[零〇一二三四五六七八九十百千万两\d０-９])[\p{Script=Han}\d０-９]{1,15}[章张]|第[零〇一二三四五六七八九十百千万两\d０-９]+|番外篇)[：:；]/u;
const sectionPattern = /^第[ \t\u3000]*[零〇一二三四五六七八九十百千万两\d０-９]+[ \t\u3000]*节/u;
const markdownHeading = /^(#{1,6})\s+(.+)$/u;
const volumePattern = /^第[零〇一二三四五六七八九十百千万两\d０-９]+[卷部篇]/u;

/**
 * 只取原文中的整行标题，不从正文中间按长度切割。
 */
export const chapterTitle = (line: string): string =>
  line
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/\s+#+$/, '')
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .trim();

/**
 * 优先按原著章号确定正文层级，避免将书名、卷名、章内小节和代码块当成剧集。
 */
export const detectHeadings = (text: string, outline: ReadonlyMap<number, number> = new Map()): number[] => {
  const numbered = new Set<number>();
  const sections = new Set<number>();
  const levels = new Map<number, number>();
  let fence = '';
  let divider = false;
  for (const { index = 0, 0: raw } of text.matchAll(/[^\r\n]+/g)) {
    const line = raw.trim();
    if (!line) continue;
    const separated = divider;
    divider = !fence && /^-{8,}$/u.test(line);
    const delimiter = line.match(/^(?:`{3,}|~{3,})/)?.[0];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence)) fence = '';
      continue;
    }
    if (fence || divider || line.length > 100) continue;
    const title = chapterTitle(line);
    if (!title || (volumePattern.test(title) && !titledChapter.test(title)) || /^(?:目录|目次|contents)$/i.test(title))
      continue;
    const level = outline.get(index) ?? line.match(markdownHeading)?.[1].length;
    if (level) levels.set(index, level);
    if (titledChapter.test(title) || (separated && dividedChapter.test(title))) {
      numbered.add(index);
      continue;
    }
    if (!level && /[。！？；，]$/u.test(title)) continue;
    if (chapterPattern.test(title)) numbered.add(index);
    else if (sectionPattern.test(title)) sections.add(index);
  }

  // 有章、回时，章内的「第一节」仍归入本章。只有节号的稿件才按节识别。
  const hasChapters = numbered.size > 0;
  if (!hasChapters) {
    for (const offset of sections) numbered.add(offset);
  }
  const chapterLevels = new Set([...numbered].map((offset) => levels.get(offset)).filter(Boolean));
  if (!numbered.size && levels.size) {
    // 没有章号时，以最外层重复出现的标题为准，跳过孤立的书名。
    const counts = new Map<number, number>();
    for (const level of levels.values()) counts.set(level, (counts.get(level) ?? 0) + 1);
    const ordered = [...counts.keys()].sort((a, b) => a - b);
    chapterLevels.add(ordered.find((level) => counts.get(level)! > 1) ?? ordered[ordered.length - 1]);
  }
  for (const [offset, level] of levels) {
    if (hasChapters && sections.has(offset)) continue;
    if (chapterLevels.has(level)) numbered.add(offset);
  }
  return [...numbered].sort((a, b) => a - b);
};

/**
 * 提取章节标题与正文。仅去掉与章名相邻的空行，保留段落和缩进。
 */
export const readChapters = ({ text, headings }: BookManuscript): BookChapter[] =>
  planManuscript(text, headings).chapters.map(({ start, script }, index) => {
    const section = text.slice(start, headings[index + 1]);
    const end = section.search(/[\r\n]/);
    return {
      start,
      title: chapterTitle(end < 0 ? section : section.slice(0, end)),
      script,
    };
  });

/**
 * 以同一份原稿快照完成一次确认。保留中途追加的单集、最近编辑位置和原文件。
 */
export const confirmChapters = (drama: Drama): Drama | undefined => {
  const book = drama.manuscript;
  if (!book || book.confirmed || !book.headings.length) return;
  const chapters = readChapters(book);
  if (chapters.some((chapter) => !chapter.title || !chapter.script.trim())) return;
  const episodes = chapters.map(({ title, script }, index) => ({
    id: crypto.randomUUID(),
    episodeTitle: '第' + (drama.episodes.length + index + 1) + '集 · ' + title,
    script,
  }));
  return {
    ...drama,
    edited: '刚刚编辑',
    episodes: [...drama.episodes, ...episodes],
    manuscript: { ...book, confirmed: true },
  };
};
