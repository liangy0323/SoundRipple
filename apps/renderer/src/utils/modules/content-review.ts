import type { EpisodeTask } from '@/types';

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' });

/**
 * 按完整字符对齐原句与配音稿，合并相邻改动，避免一句中两次润色之间的原文被染色。
 * 只用于显示，不改写台词或原稿坐标。
 */
export const compareLineText = (original: string, spoken: string): { before: string; after: string }[] => {
  const before = Array.from(graphemes.segment(original), (part) => part.segment);
  const after = Array.from(graphemes.segment(spoken), (part) => part.segment);
  const parts: { before: string; after: string }[] = [];
  let i = 0;
  let end = before.length;
  let limit = after.length;
  while (i < end && before[i] === after[i]) i++;
  let j = i;
  if (i) parts.push({ before: before.slice(0, i).join(''), after: after.slice(0, i).join('') });
  while (end > i && limit > j && before[end - 1] === after[limit - 1]) {
    end--;
    limit--;
  }

  // 只对中间不同的部分求最长公共子序列。大段重写时整块标出，限制单行内存和计算量。
  const height = end - i + 1;
  const width = limit - j + 1;
  if (height > 1 && width > 1 && height * width <= 256 * 1024) {
    const lengths = new Uint16Array(height * width);
    const at = (row: number, col: number): number => (end - row) * width + limit - col;
    for (let row = end - 1; row >= i; row--) {
      for (let col = limit - 1; col >= j; col--) {
        const pos = at(row, col);
        lengths[pos] =
          before[row] === after[col] ? lengths[pos - width - 1] + 1 : Math.max(lengths[pos - width], lengths[pos - 1]);
      }
    }
    while (lengths[at(i, j)] > 0) {
      const from = i;
      const to = j;
      const same = before[i] === after[j];
      while (i < end && j < limit && (before[i] === after[j]) === same) {
        if (same) {
          i++;
          j++;
        } else if (lengths[at(i + 1, j)] >= lengths[at(i, j + 1)]) i++;
        else j++;
      }
      parts.push({ before: before.slice(from, i).join(''), after: after.slice(to, j).join('') });
    }
  }
  if (i < end || j < limit)
    parts.push({ before: before.slice(i, end).join(''), after: after.slice(j, limit).join('') });
  if (end < before.length) parts.push({ before: before.slice(end).join(''), after: after.slice(limit).join('') });
  return parts;
};

// 仅是本地编辑提示。词语本身不能代表平台判定，避免按年龄或职业简单标记。
const riskTerms =
  /检验尸体|解剖尸体|验尸|碎尸|肢解|血肉模糊|血流成河|鲜血喷涌|割喉|斩首|砍下脑袋|杀了你|弄死你|炸死|强奸|性侵|猥亵|自杀方法|教你制毒|制作炸弹/gu;

/** 返回本句中值得结合语境检查的词。 */
export const contentRisks = (text: string): string[] => [...new Set(text.match(riskTerms))];

const inputErrors = new Set([
  'InputTextSensitiveContentDetected',
  'InputTextRiskDetection',
  'SensitiveContentDetected',
  'SensitiveContentDetected.Violence',
  'SensitiveContentDetected.SevereViolation',
]);

/** 仅输入文本被拒时使用录制段号，输出、音频、版权和网络错误不触发润色。 */
export const rejectedRange = (task: EpisodeTask | undefined, count: number): [number, number] | undefined => {
  if (!task?.recording || !['blocked', 'failed'].includes(task.status)) return;
  const { firstLine: first, lastLine: last, diagnostic } = task.recording;
  if (diagnostic?.action !== 'generate' || !inputErrors.has(diagnostic.errorCode ?? '')) return;
  if (
    first &&
    last &&
    Number.isSafeInteger(first) &&
    Number.isSafeInteger(last) &&
    first >= 1 &&
    first <= last &&
    last <= count &&
    last - first < 100
  )
    return [first, last];
};

/** 明确给出句号时按原顺序定位，越界或多个范围均不回退到旧选区。 */
export const requestedLines = (value: string, count: number): number[] | undefined => {
  const numbers = value.match(/\d+/gu);
  if (!numbers) return;
  const match = value.match(/(?:第\s*)?(\d+)\s*(?:句?\s*[-—–~～至到]\s*(?:第\s*)?(\d+))?\s*句/u);
  if (!match || numbers.length !== (match[2] ? 2 : 1)) return [];
  const first = Number(match[1]);
  const last = Number(match[2] ?? match[1]);
  if (first < 1 || last < first || last > count || last - first >= 100) return [];
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
};
