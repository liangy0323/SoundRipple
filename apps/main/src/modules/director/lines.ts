import { z } from 'zod';
import type { LineRange } from '@soundripple/shared';
import { UNLINKED_CHARACTER } from '@/constants';
import type { DirectorAttribution, DirectorInput, DirectorPart } from '@/types';

/**
 * 分块和回拼使用同一组对白边界。没有配对的引号仍保留在原文中。
 */
export const QUOTES = new Map([
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
  ['"', '"'],
]);

/**
 * 片段只是可选边界。保留全部标点、换行和重复内容，不在这里决定说话人和台词。
 * 右引号跟随前文，左引号跟随后文，连续标点不拆开。
 */
export const splitSource = (text: string): DirectorPart[] => {
  const parts: DirectorPart[] = [];
  let start = 0;
  let quoted = false;
  const cut = (at: number) => {
    const end = at + (text.slice(at).match(/^\s*/u)?.[0].length ?? 0);
    if (end <= start || !text.slice(start, end).trim()) return;
    parts.push([parts.length + 1, text.slice(start, end)]);
    start = end;
  };
  for (const { index, 0: mark } of text.matchAll(/[\r\n]+|[，。！？；：、…,:;!?]+|[“”「」『』"]/gu)) {
    if (index < start) continue;
    const stop = index + mark.length;
    const opens = mark === '"' ? !quoted : QUOTES.has(mark);
    if (mark === '"') quoted = !quoted;
    if (/[\r\n]/u.test(mark)) cut(stop);
    else if (opens) cut(index);
    else if (!/[”」』]/u.test(text[stop] ?? '') && !(quoted && text[stop] === '"')) cut(stop);
  }
  cut(text.length);
  return parts;
};

const label = z
  .string()
  .trim()
  .regex(/^[^\r\n]*$/u)
  .refine((value) => !value.includes('\0'));
const id = z.number().int().positive();
const kind = z.enum(['narration', 'dialogue', 'thought', 'broadcast', 'message', 'note']);
const speaker = label.max(128);
const proposal = z.strictObject({
  lines: z.array(z.union([z.tuple([id, id, kind, speaker]), z.tuple([id, id, kind, speaker, label.max(160)])])).min(1),
});

// JSON 与校验异常可能含原稿，错误只允许向调用方报告类别。
const parse = (response: string) => {
  try {
    const raw = response.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu, '$1');
    return proposal.parse(JSON.parse(raw)).lines;
  } catch {
    throw new Error('DIRECTOR_FORMAT');
  }
};

const resolveSpeaker = (row: DirectorAttribution, characters: DirectorInput['characters']) => {
  const name = row.speaker;
  const narrator = name === '旁白';
  const matches = characters.filter((role) => role.name === name);
  const speaker = narrator ? '@narrator' : matches.length === 1 ? matches[0].id : '';
  let issue = row.issue;
  if ((row.kind === 'narration' && !narrator) || (narrator && !['narration', 'note'].includes(row.kind)))
    issue ||= '请核对表达方式和说话人';
  if (!speaker) issue ||= name ? UNLINKED_CHARACTER : '请确认说话人';
  if (!issue) return { speaker };
  if (speaker) return { speaker: '', suggestion: speaker, issue };
  return { speaker: '', candidate: name || undefined, issue };
};

const startsParagraph = (source: string, position: number) => {
  while (position && /[ \t\u3000]/u.test(source[position - 1])) position--;
  return !position || /[\r\n]/u.test(source[position - 1]);
};

/**
 * 只用本地片段长度换算全稿坐标。首末编号均包含，必须严格连续并覆盖整块。
 * 模型合并了同一说话人的多段文字时仍按原换行分开朗读。
 */
export const alignLines = (input: DirectorInput, end: number, parts: DirectorPart[], response: string): LineRange[] => {
  const { source, offset, characters } = input;
  const rows: DirectorAttribution[] = [];
  let cursor = offset + (source.slice(offset, end).match(/^\s*/u)?.[0].length ?? 0);
  let next = 1;
  for (const [first, last, kind, speaker, issue] of parse(response)) {
    if (first !== next || first > last || last > parts.length) throw new Error('DIRECTOR_COVERAGE');
    for (; next <= last; next++) {
      const text = parts[next - 1][1];
      cursor += text.length;
      if (next === last || /[\r\n]/u.test(text)) rows.push({ stop: cursor, kind, speaker, issue });
    }
  }
  if (next !== parts.length + 1 || cursor > end || source.slice(cursor, end).trim())
    throw new Error('DIRECTOR_COVERAGE');

  // 只允许从确有正文的行尾排除右引号。单独成行的引号保留给校对，不能产生空台词。
  const endings = new Set<number>();
  for (const [i, row] of rows.entries()) {
    const start = i ? rows[i - 1].stop : offset;
    const text = source.slice(start, row.stop).trimEnd();
    if (text.slice(0, -1).trim()) endings.add(start + text.length - 1);
  }
  let position = offset;
  let closing = -1;
  return rows.map((row, index): LineRange => {
    const excluded: NonNullable<LineRange['excluded']> = [];
    const skip = (length: number, reason: (typeof excluded)[number]['reason']) => {
      if (length) excluded.push({ start: position, end: position + length, reason });
      position += length;
    };
    const spaces = () => skip(source.slice(position, row.stop).match(/^\s*/u)?.[0].length ?? 0, 'spacing');
    spaces();
    const prefix = source.slice(position, position + row.speaker.length + 1);
    if (
      row.speaker &&
      (prefix === row.speaker + '：' || prefix === row.speaker + ':') &&
      startsParagraph(source, position) &&
      (row.speaker === '旁白' || (row.kind !== 'narration' && !/(?:说|问|答|喊|心想|说道)$/u.test(row.speaker))) &&
      source.slice(position + prefix.length, row.stop).trim()
    ) {
      skip(prefix.length, 'label');
      spaces();
    }

    // 仅排除包住完整发声内容的成对引号。正文里的书名、人名和引号保持原样。
    const quote = QUOTES.get(source[position]);
    if (quote && closing < 0 && row.kind !== 'narration') {
      const right = source.indexOf(quote, position + 1);
      if (endings.has(right) && source.slice(position + 1, Math.min(right, row.stop)).trim()) {
        closing = right;
        skip(1, 'quote');
        spaces();
      }
    }
    const start = position;
    const text = source.slice(start, closing < 0 ? row.stop : Math.min(closing, row.stop)).trimEnd();
    if (!text || /[\r\n\ud800-\udfff]/u.test(text)) throw new Error('DIRECTOR_COVERAGE');
    position += text.length;
    const line: LineRange = { start, end: position, kind: row.kind, ...resolveSpeaker(row, characters) };
    if (/^[“”「」『』"\s]+$/u.test(text)) line.issue = '这句只有引号，请核对原稿';
    if (line.kind === 'thought' && /^(?:他|她|我)?(?:心想|暗想|心道|心里想|心里犯嘀咕)\s*[，,：:]/u.test(text))
      line.issue = '心声开头可能包含旁白的引导语，请核对分界';
    spaces();
    if (position === closing) {
      skip(1, 'quote');
      closing = -1;
      spaces();
    }
    if (position !== row.stop) throw new Error('DIRECTOR_COVERAGE');
    if (index === rows.length - 1) skip(end - position, 'spacing');
    if (excluded.length) line.excluded = excluded;
    return line;
  });
};

/**
 * 以原文相交范围复核，允许同一说话人分句位置不同。类型或归属出现分歧只保留建议。
 */
export const compareReadings = (draft: LineRange[], review: LineRange[]): LineRange[] => {
  let index = 0;
  return draft.map((line) => {
    while (index < review.length && review[index].end <= line.start) index++;
    const first = review[index];
    let issue = line.issue;
    for (let i = index; i < review.length && review[i].start < line.end; i++) {
      const other = review[i];
      if (other.issue && (!issue || issue === UNLINKED_CHARACTER)) issue = other.issue;
      if (
        other.kind !== line.kind ||
        other.speaker !== line.speaker ||
        other.candidate !== line.candidate ||
        other.suggestion !== line.suggestion
      )
        return {
          ...line,
          speaker: '',
          suggestion: line.speaker || line.suggestion,
          issue: '两次分析的归属或表达方式不同，请核对原文',
        };
    }
    // 编号已经完整覆盖。一轮将署名单独成句，另一轮把它列为非朗读标记时，保留分歧供人工核对。
    if (!first || first.start >= line.end) return { ...line, issue: '请核对这句是否为署名或引号' };
    return issue === line.issue ? line : { ...line, issue };
  });
};
