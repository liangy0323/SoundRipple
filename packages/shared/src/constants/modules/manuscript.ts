import type { ManuscriptPlan } from '../../types';
import { inspectAuthorNote } from './author-note';

const STATION = /(?:书网|書網|小说网|文学网|书屋|书库|阅读网|书阁|书城|电子书|本站|下载站)/u;
const ADDRESS = /(?:https?:\/\/|www\.|[\da-z-]+\.(?:com|net|org|cn|cc|me|biz|top|info)\b)/iu;
const WATERMARK =
  /^[\p{Script=Han}]{1,14}(?:网|網|閣|阁|站|库|庫|屋)www[.。][\p{L}\p{N}().。-]{2,50}[.。](?:com|cn|org|net|cc|me|top)$/iu;
const STAMP = /^[[【(][^\]】)]{1,20}(?:网|網|阁|站|库|屋)[\]】)](?:[\d:./-]+(?:字数:?\d+)?|字数:?\d+)$/u;
const NOTICE =
  /^(?:本书[为由]|本章[为由]|本书来自|更多精彩|欢迎访问|请记住本站|本站提供|首发于|电子书下载|下载地址|小说下载|免费阅读|请收藏本站|手机阅读|最新章节|TXT下载)/iu;

// 仅在比对时消除全角、间隔符与站点水印里的形似字符。正文和候选始终使用原文。
const classify = (line: string): 'keep' | 'remove' | 'review' => {
  if (!line || line.length > 320 || /[“”「」『』"]/u.test(line)) return 'keep';
  const compact = line.normalize('NFKC').replace(/[\s＊*·_|\x60]/gu, '');
  if (
    STAMP.test(compact) ||
    /^[[【(][\p{Script=Han}]{1,14}(?:书网|書網|小说网|文学网|下载站|阅读网)[\]】)]$/u.test(compact) ||
    WATERMARK.test(compact.replace(/ω/giu, 'w').replace(/ο/giu, 'o').replace(/°/gu, '')) ||
    /^[-=—]+用户上传之内容(?:开始|结束)[-=—]+$/u.test(compact) ||
    /^(?:声明|版权声明):.*(?:网络收集|仅供学习|本站提供)/u.test(compact)
  )
    return 'remove';

  const link = (compact.includes('.') || compact.includes('://')) && ADDRESS.test(compact);
  const site = STATION.test(compact);
  if (/[。？！]/u.test(compact.slice(0, -1))) return 'keep';
  if (NOTICE.test(compact) && (link || (site && /下载|整理|免费阅读|访问|首发|收藏本站/u.test(compact))))
    return 'remove';
  if (
    (link && /^(?:https?:\/\/|www\.|[\da-z-]+\.|[[【(]|来源|原载|地址|网址|请访问|更多精彩)/iu.test(compact)) ||
    /^(?:手机阅读|最新章节|免费阅读|扫描二维码|本章未完|请收藏本站)/u.test(compact) ||
    (site &&
      /(?:关注|更新|连载|记住|收藏|阅读|首发|章节|下载|整理|访问|本站提供|二维码|[网網阁库站屋]$)/u.test(compact))
  )
    return 'review';
  return 'keep';
};

// 与章节预览一致，只去掉边界换行，不 trim 段首缩进或改写内部空行。
const withoutEdgeBreaks = (text: string): string => {
  const first = text.search(/[^\r\n]/u);
  if (first < 0) return '';
  let end = text.length;
  while (text[end - 1] === '\r' || text[end - 1] === '\n') end--;
  return text.slice(first, end);
};

/**
 * 以固定目录切出各章，再逐行略过确定杂讯和已经复核的候选。模型只能指定候选编号，
 * 不能提交替换正文或任意删除区间。目录与编号有误即拒绝，整章会被清空时保留原章。
 */
export const planManuscript = (
  text: string,
  headings: readonly number[],
  approved: readonly number[] = []
): ManuscriptPlan => {
  if (!Array.isArray(approved)) throw new Error('无效的清洗结果');
  const selected = new Set<number>();
  for (const id of approved) {
    if (!Number.isSafeInteger(id) || id < 0 || selected.has(id)) throw new Error('无效的清洗编号');
    selected.add(id);
  }
  const candidates = new Map<string, number>();
  let removed = 0;
  const chapters = headings.map((start, index) => {
    if (
      !Number.isSafeInteger(start) ||
      start <= (headings[index - 1] ?? -1) ||
      start >= text.length ||
      (start && !/[\r\n]/u.test(text[start - 1]))
    )
      throw new Error('章节位置无效');
    const section = text.slice(start, headings[index + 1]);
    const body = withoutEdgeBreaks(section.replace(/^[^\r\n]*/u, ''));
    let count = 0;
    const approvedLine = (line: string): boolean => {
      const id = candidates.get(line) ?? candidates.size;
      candidates.set(line, id);
      return selected.has(id);
    };
    // 候选编号只依赖原稿和目录。勾选其他行不能导致新候选出现或编号变化。
    const tail = inspectAuthorNote(body);
    let script = body.replace(/[^\r\n]+(?:\r\n?|\n|$)/gu, (raw, offset: number) => {
      const line = raw.trim();
      if (tail && offset >= tail.offset) {
        if (!tail.promotion && !approvedLine(tail.line)) return raw;
      } else {
        const decision = classify(line);
        if (decision === 'keep' || (decision === 'review' && !approvedLine(line))) return raw;
      }
      if (line) count++;
      return '';
    });
    // 站点广告可能在附言之后。移除广告后只再检查明确的篇末推广，不追加候选。
    if (!tail && count) {
      const note = inspectAuthorNote(script);
      if (note?.promotion) {
        count += script
          .slice(note.offset)
          .split(/\r\n?|\n/u)
          .filter((line) => line.trim()).length;
        script = script.slice(0, note.offset);
      }
    }
    if (!count || !script.trim()) return { start, script: body };
    removed += count;
    return { start, script: withoutEdgeBreaks(script) };
  });
  for (const id of selected) if (id >= candidates.size) throw new Error('清洗编号超出候选范围');
  return { chapters, removed, candidates: [...candidates.keys()] };
};
