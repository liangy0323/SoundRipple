import type { LineRange } from '@soundripple/shared';

/**
 * 只输出原文区间和角色标识。没有明确说话人的引语保留到人工校对。
 */
export const parseParagraphs = (text: string, offset: number, people: ReadonlyMap<string, string>): LineRange[] => {
  const lines: LineRange[] = [];
  for (const { index, 0: paragraph } of text.matchAll(/[^\r\n]+/gu)) {
    const label = paragraph.match(/^\s*([^：:，。！？“”「」]{1,16})[：:]/u)?.[1].trim();
    const start = offset + index;
    if (label && (people.has(label) || (!/[“「"]/u.test(paragraph) && !/[说问喊道答]$/u.test(label)))) {
      const speaker = people.get(label) ?? '';
      lines.push({
        start,
        end: start + paragraph.length,
        speaker,
        issue: speaker ? undefined : '原稿署名尚未匹配角色',
      });
      continue;
    }
    const pieces = [...paragraph.matchAll(/“[^”]*”?|「[^」]*」?|"[^"]*"?|[^“「"。！？]+[。！？]*|[。！？]+/gu)];
    for (const [i, part] of pieces.entries()) {
      if (!part[0].trim()) continue;
      const left = start + part.index;
      const range = { start: left, end: left + part[0].length };
      if (!/^[“「"]/u.test(part[0])) {
        lines.push({ ...range, speaker: '@narrator' });
        continue;
      }
      const cues = [pieces[i - 1]?.[0], pieces[i + 1]?.[0]].filter(
        (cue) => cue && !/^[“「"]/u.test(cue) && /[说问答喊道叫]|低语|嘀咕/u.test(cue)
      );
      const candidates = [...people].filter(
        ([name, id]) => id !== '@narrator' && cues.some((cue) => cue.includes(name))
      );
      const single = candidates.length === 1 ? candidates[0] : undefined;
      if (single && cues.some((cue) => cue.trim().startsWith(single[0]))) lines.push({ ...range, speaker: single[1] });
      else
        lines.push({
          ...range,
          speaker: '',
          suggestion: single?.[1],
          issue: candidates.length > 1 ? '上下文出现多个可能的说话人' : '引语缺少明确署名，请对照前后文',
        });
    }
  }
  return lines;
};
