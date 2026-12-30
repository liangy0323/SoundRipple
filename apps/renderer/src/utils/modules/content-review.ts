import type { EpisodeTask } from '@/types';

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
