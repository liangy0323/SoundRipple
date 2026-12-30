import type { ManuscriptPlan } from '../../types';

/** 仅切分章节边界。章内的附言、水印、重复行和缩进全部交给单集确认。 */
export const planManuscript = (text: string, headings: readonly number[]): ManuscriptPlan => {
  const chapters = headings.map((start, index) => {
    if (
      !Number.isSafeInteger(start) ||
      start < 0 ||
      start >= text.length ||
      (index > 0 && start <= headings[index - 1]) ||
      (start > 0 && !/[\r\n]/u.test(text[start - 1])) ||
      /[\r\n]/u.test(text[start])
    )
      throw new Error('章节位置无效');
    const section = text.slice(start, headings[index + 1]);
    const end = section.search(/[\r\n]/u);
    let script = end < 0 ? '' : section.slice(end).replace(/^[\r\n]+|[\r\n]+$/gu, '');
    if (index + 1 < headings.length) script = script.replace(/[\r\n]+[ \t]*-{8,}[ \t]*$/u, '');
    return { start, script };
  });
  return { chapters };
};

/** 仅去掉用户勾选的整行，保留其余行的原始换行、缩进和空行。 */
export const excludeSourceLines = (source: string, indices: readonly number[]): string => {
  const removed = new Set(indices);
  const rows = source.split(/(?<=\n)|(?<=\r)(?!\n)/u);
  if (indices.some((i) => !Number.isSafeInteger(i) || !rows[i]?.trim())) return source;
  const kept = rows.filter((_, index) => !removed.has(index)).join('');
  return kept.trim() ? kept : source;
};
