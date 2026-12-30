import type { ProductionLine, ProductionSegment } from '@soundripple/shared';
import type { ProductionVoice } from '@/types';

// Seed Audio 1.5 参考生成。文字上限含映射和提示，声音按实际引用去重。
const LIMITS = { characters: 10_000, references: 6, seconds: 360 };
const OPENING = '中文多人有声剧，普通话。';
const RULES =
  '严格按顺序演绎每行冒号后的原文，包括全部旁白、动作叙述和心声，不增删、不改写，不读角色名、括号标记和说明。心声仍由角色本人演绎。';
const LABELS = {
  thought: '（心声）',
  message: '（群消息）',
  note: '（便条）',
  narration: '',
  dialogue: '',
  broadcast: '',
};

// 采用每秒两个正文字符的保守预算，每条另留停顿。仅用于选择分界和提示风险，不用于计费或拦截单句。
const SPEECH_BUDGET = LIMITS.seconds * 2;
const count = (text: string) => Array.from(text).length;
const mapping = (name: string, slot: number) => name + '使用@音频' + slot;
const TOO_LONG = '完整提示超过单次文字上限，请返回校对拆句或缩短角色名。';

/**
 * 预检失败只返回从 1 开始的本集台词序号和修正建议，不携带用户原文、音色标识或文件地址。
 */
export class ProductionError extends Error {
  readonly line: number;

  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

// 原稿跨行时沿用同一说话人。逐行补标签，保留空行、缩进、原有换行符和原句序号。
const formatLine = (text: string, label: string, line: number) => {
  const cost = count(label);
  let characters = count(text);
  let units = characters;
  const body = text.replace(/^.+/gmu, (row) => {
    if (!row.trim()) return row;
    characters += cost;
    if (characters > LIMITS.characters) throw new ProductionError(line, TOO_LONG);
    units += 2;
    return label + row;
  });
  return { body, characters, units };
};

/**
 * 从逐句校对结果生成连续、不重叠的录制区间，起点从 0 开始，终点不含。
 * 按本剧选角顺序过滤出本段角色。文本中的编号和声音引用必须从同一张表生成。
 * 单句超过本地时长预算时独立成段并标注风险，保留整句供创作者判断。
 * 全程只读本地输入，任一行不能安全编排时抛出 ProductionError，禁止截断或跳过原文。
 */
export const compileProduction = (
  lines: readonly ProductionLine[],
  cast: readonly ProductionVoice[],
  fixedEnds: ReadonlySet<number> = new Set()
): Array<Omit<ProductionSegment, 'action'> & { text: string; references: string[] }> => {
  if (!lines.length) throw new ProductionError(1, '未找到台词，请重新核对剧本。');
  const roles = new Map(cast.map((role, order) => [role.id, { ...role, order }]));
  const castNames = new Set(cast.map(({ name }) => name));
  const versions = new Map<string, string>();
  const rows = lines.map(({ speaker, kind, text }, index) => {
    const role = roles.get(speaker);
    if (!role?.version || !role.reference || !speaker || roles.size !== cast.length)
      throw new ProductionError(index + 1, '请重新核对说话人及其音色。');
    if (kind !== undefined && !Object.hasOwn(LABELS, kind))
      throw new ProductionError(index + 1, '无法识别这句的表达方式，请重新核对剧本。');
    if (!role.name.trim() || /[\r\n\u2028\u2029:：，]|@音频/u.test(role.name))
      throw new ProductionError(index + 1, '角色名含有映射分隔符，请修改角色名称。');
    if (!text.trim() || /@音频\s*\d/u.test(text))
      throw new ProductionError(index + 1, '台词为空或存在音频引用标记，请核对原稿。');
    // 旧版本地分句有时会把行首署名保留在正文里。不能擅自删字，也不能加一遍署名后把原署名念出来。
    const prefix = !kind && text.match(/^([^：:\r\n]+)[：:]/u)?.[1].trim();
    if (prefix && castNames.has(prefix))
      throw new ProductionError(index + 1, '旧稿的正文里仍有角色署名，请在原稿对照中重新分析该集。');
    if (versions.has(role.version) && versions.get(role.version) !== role.reference)
      throw new ProductionError(index + 1, '同一音色版本对应的声音不一致，请重新选声。');
    versions.set(role.version, role.reference);
    const label = role.name + (kind ? LABELS[kind] : '') + '：';
    return { role, ...formatLine(text, label, index + 1) };
  });

  const segments: ReturnType<typeof compileProduction> = [];
  for (let start = 0; start < rows.length; ) {
    const used = new Set<string>();
    const sources = new Set<string>();
    let characters = count(OPENING + '\n' + RULES);
    let speech = 0;
    let end = start;
    let pause = start;
    while (end < rows.length && (end === start || !fixedEnds.has(end))) {
      const { role, body, units, characters: size } = rows[end];
      if (!sources.has(role.reference) && sources.size === LIMITS.references) break;
      // 编号均为一位。映射后的逗号或句号占一字，正文前换行也纳入完整文本长度。
      if (!used.has(role.id)) characters += count(mapping(role.name, 1)) + 1;
      characters += size + 1;
      speech += units;
      if (characters > LIMITS.characters || (speech > SPEECH_BUDGET && end > start)) break;
      used.add(role.id);
      sources.add(role.reference);
      end++;
      // 只在必须分段时回退。尽量让问答、引导语、心声和紧接的本人对白留在一起。
      const next = lines[end];
      const continuesThought =
        lines[end - 1].kind === 'thought' && next?.kind === 'dialogue' && next.speaker === role.id;
      if (!continuesThought && /[。！.!…][”’」』）]*$/u.test(body.trimEnd())) pause = end;
    }
    if (end === start) throw new ProductionError(start + 1, TOO_LONG);
    if (!fixedEnds.has(end) && end < rows.length && pause > start) end = pause;

    const part = rows.slice(start, end);
    const speakers = [...new Set(part.map(({ role }) => role))].sort((a, b) => a.order - b.order);
    const references = [...new Set(speakers.map((role) => role.reference))];
    const slots = Object.fromEntries(speakers.map(({ id, reference }) => [id, references.indexOf(reference) + 1]));
    const names = new Set<string>();
    const header = speakers.map(({ id, name }) => {
      if (names.has(name))
        throw new ProductionError(
          start + part.findIndex(({ role }) => role.id === id) + 1,
          '同段角色重名，请先区分角色名称。'
        );
      names.add(name);
      return mapping(name, slots[id]);
    });
    const text = [OPENING + header.join('，') + '。', RULES, ...part.map(({ body }) => body)].join('\n');
    for (const [i, { role }] of part.entries()) {
      if (references[slots[role.id] - 1] !== role.reference)
        throw new ProductionError(start + i + 1, '声音映射不一致，请重新核对角色配音。');
    }
    const risk = rows[start].units > SPEECH_BUDGET ? { longLine: true as const } : {};
    segments.push({ start, end, text, references, slots, ...risk });
    start = end;
  }
  return segments;
};
