import type { LineRange } from '../../types';

/**
 * 每个文本请求只复核少量已去重的短行。章节确认页按同一上限展示请求次数。
 */
export const MANUSCRIPT_BATCH = 40;

/** 润色只替换一句朗读文本，禁止空白、换行和音频引用标记。 */
export const validSpokenText = (text: unknown): text is string =>
  typeof text === 'string' &&
  text.length <= 2000 &&
  text.trim() === text &&
  /[\p{L}\p{N}]/u.test(text) &&
  !/[\r\n\u2028\u2029]|@音频|\p{Cc}/u.test(text);

/**
 * 分界位置使用原文的 UTF-16 偏移。两侧都要有可朗读的字词，不能切开复合字符或换行。
 * 制作台预览与主进程保存使用相同的判断，主进程只按库内原稿重新计算。
 */
export const canSplitLine = (text: string, offset: number): boolean => {
  if (!Number.isSafeInteger(offset) || offset <= 0 || offset >= text.length) return false;
  const words = /[\p{L}\p{N}]/u;
  if (!words.test(text.slice(0, offset)) || !words.test(text.slice(offset))) return false;
  return new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text).containing(offset)?.index === offset;
};

/**
 * 人物与旁白互换时同步对白、心声或叙述的类型，播报等独立表达方式不随说话人变更。
 */
export const assignLineKind = (kind: LineRange['kind'], speaker: string): LineRange['kind'] => {
  if (speaker === '@narrator' && (kind === 'dialogue' || kind === 'thought')) return 'narration';
  if (speaker !== '@narrator' && kind === 'narration') return 'dialogue';
  return kind;
};
