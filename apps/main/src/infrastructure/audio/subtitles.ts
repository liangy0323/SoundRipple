import type { LineTiming } from '@/types';

// 方舟可能把一句台词拆成多个字幕，也可能将连续短句合成一条。只采信可顺序对齐的时间。
// 原文与润色结果始终来自当前成片的本地记录，不把字幕文本作为新稿。
const normalize = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

const time = (value: string): number => {
  const [hours, minutes, seconds, ms] = value.split(/[:,.]/).map(Number);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms;
};

const stamp = /^(\d{1,2}:[0-5]\d:[0-5]\d[,.]\d{3})\s*-->\s*(\d{1,2}:[0-5]\d:[0-5]\d[,.]\d{3})/;

/** 只保留句首时间和估算标记，缺少时间时在同一录音段内插值。 */
export const alignSegment = (lines: string[], duration: number, srt = ''): LineTiming => {
  const offsets: number[] = [];
  let script = '';
  for (const line of lines) {
    offsets.push(script.length);
    script += normalize(line) || ' ';
  }
  let cursor = 0;
  let last = -1;
  const points = new Map<number, number>();
  const matched = new Set<number>();
  for (const block of srt.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const rows = block.trim().split('\n');
    const index = rows.findIndex((row) => stamp.test(row));
    if (index < 0) continue;
    const [, from, to] = rows[index].match(stamp)!;
    const start = time(from);
    const end = time(to);
    if (start <= last || start >= duration || end <= start) continue;
    const body = rows
      .slice(index + 1)
      .join('')
      .replace(/<[^>]{1,64}>/g, '');
    let phrase = normalize(body);
    let at = script.indexOf(phrase, cursor);
    if (at < 0) {
      phrase = normalize(body.replace(/^[^:：]{1,32}[:：]/u, ''));
      at = script.indexOf(phrase, cursor);
    }
    if (!phrase || at < 0) continue;
    points.set(at, start);
    matched.add(at);
    cursor = at + phrase.length;
    last = start;
    if (end < duration) points.set(cursor, end);
  }
  // 字幕结束时刻只作为插值边界，下一条字幕的起点优先。
  const sorted = [...points].sort(([a], [b]) => a - b);
  const anchors: [number, number][] = [[0, points.get(0) ?? 0]];
  for (const [pos, ms] of sorted) {
    if (pos && ms > anchors[anchors.length - 1][1]) anchors.push([pos, ms]);
  }
  if (anchors[anchors.length - 1][0] < script.length) anchors.push([script.length, duration]);
  let right = 1;
  let estimated = false;
  const startsMs = offsets.map((offset) => {
    while (anchors[right][0] <= offset) right++;
    const [leftPos, leftTime] = anchors[right - 1];
    const [rightPos, rightTime] = anchors[right];
    if (!matched.has(offset) || leftPos !== offset) estimated = true;
    return leftTime + ((rightTime - leftTime) * (offset - leftPos)) / (rightPos - leftPos);
  });
  return { startsMs, estimated };
};

/** 同一份句首毫秒数供播放器与 UTF-8 LRC 使用，分钟不在一小时处归零。 */
export const formatLrc = (lines: string[], startsMs: number[]): string => {
  if (!lines.length || startsMs.length !== lines.length) throw new Error('EXPORT_SOURCE');
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    lines
      .map((line, i) => {
        const cs = Math.floor(startsMs[i] / 10);
        const timestamp = pad(Math.floor(cs / 6000)) + ':' + pad(Math.floor(cs / 100) % 60) + '.' + pad(cs % 100);
        return '[' + timestamp + ']' + line.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();
      })
      .join('\r\n') + '\r\n'
  );
};
