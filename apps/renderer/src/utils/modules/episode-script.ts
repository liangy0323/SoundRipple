import { assignLineKind, canSplitLine } from '@soundripple/shared';
import type { Drama, EpisodeTask, ScriptLine, ScriptRow, StudioSpeaker, StudioStage } from '@/types';

/**
 * 运行中的任务优先，完成或取消后由制作台实际阶段决定下一步。
 */
export const episodeAction = (stage: StudioStage, task?: EpisodeTask, hasMaster = false): string => {
  if (task?.status === 'queued') return '查看排队';
  if (task?.recording && ['paused', 'failed', 'blocked'].includes(task.status)) return '查看并处理';
  if (task && task.status !== 'done') return '查看进度';
  if (stage === 'source') return '制作剧本';
  if (stage === 'cast') return '角色配音';
  if (stage === 'review') return '校对台词';
  if (stage === 'produce') return '进入制作';
  return hasMaster ? '回听成品' : '继续制作';
};

/**
 * 旁白按作品选声，不写入人物列表。
 */
export const narrator = '@narrator';

/**
 * 构建作品选角表，保留未绑定的旁白。
 */
export const studioSpeakers = (drama: Drama): StudioSpeaker[] => [
  { id: narrator, name: '旁白', voiceId: drama.narratorVoiceId ?? '' },
  ...drama.characters,
];

/**
 * 各处统一使用剧本中的发声方式。
 */
export const lineKinds = {
  dialogue: '对白',
  narration: '叙述',
  thought: '心声',
  message: '群消息',
  broadcast: '播报',
  note: '便条',
};

/**
 * 阅读和导出使用同一份逐句标签。保留未建角色和争议人选，不把猜测当作已确认的发声者。
 */
export const getScriptRows = (lines: readonly ScriptLine[], speakers: readonly StudioSpeaker[]): ScriptRow[] => {
  const names = new Map(speakers.map(({ id, name }) => [id, name]));
  return lines.map(({ start, text, speaker, kind, candidate, suggestion, issue }) => {
    const name = names.get(speaker);
    const alternative = candidate || (suggestion && names.get(suggestion));
    const reason = issue || (!name ? '请确认说话人' : undefined);
    return {
      start,
      text,
      label: name || alternative || '待确认',
      kind: kind ? lineKinds[kind] : '',
      issue: reason && alternative && name && name !== alternative ? reason + ' · 候选 ' + alternative : reason,
    };
  });
};

/**
 * 按原文顺序逐行导出，保留重复台词和必要的语义标注。
 */
export const formatScript = (rows: readonly ScriptRow[]): string =>
  rows
    .map(({ text, label, kind, issue }) => {
      const detail = [
        kind !== '对白' && kind !== '叙述' ? kind : '',
        issue && label !== '待确认' ? '待确认' : '',
      ].filter(Boolean);
      return label + (detail.length ? '（' + detail.join(' · ') + '）' : '') + '：' + text;
    })
    .join('\n');

/**
 * 只识别本地可以定位的署名。无依据的引语留给作者，不自动塞给旁白。
 */
export const analyzeScript = (text: string, speakers: readonly StudioSpeaker[], offset = 0): ScriptLine[] => {
  const lines: ScriptLine[] = [];
  const roles = speakers.filter((item) => item.id !== narrator);
  for (const { index = 0, 0: paragraph } of text.matchAll(/[^\r\n]+/gu)) {
    const label = paragraph.match(/^\s*([^：:，。！？“”「」]{1,16})[：:]/u);
    const named = speakers.find((role) => role.name === label?.[1].trim());
    if (named || (label && !/[“「"]/u.test(paragraph) && !/[说问喊道答]$/u.test(label[1]))) {
      lines.push({
        start: offset + index,
        text: paragraph,
        speaker: named?.id ?? '',
        issue: named ? undefined : '原稿署名「' + label?.[1] + '」还没有匹配角色',
      });
      continue;
    }
    const parts = [...paragraph.matchAll(/“[^”]*”?|「[^」]*」?|"[^"]*"?|[^“「"。！？]+[。！？]*|[。！？]+/gu)];
    for (const [partIndex, match] of parts.entries()) {
      const raw = match[0];
      if (!raw.trim()) continue;
      const start = offset + index + match.index;
      if (!/^[“「"]/u.test(raw)) {
        lines.push({ start, text: raw, speaker: narrator });
        continue;
      }
      const neighbors = [parts[partIndex - 1]?.[0] ?? '', parts[partIndex + 1]?.[0] ?? ''];
      const cues = neighbors
        .filter((part) => !/^[“「"]/u.test(part))
        .filter((part) => /[说问答喊道叫]|低语|嘀咕/u.test(part));
      const candidates = roles.filter((role) => cues.some((part) => part.includes(role.name)));
      const single = candidates.length === 1 ? candidates[0] : undefined;
      const explicit = single && cues.some((part) => part.trim().startsWith(single.name));
      lines.push({
        start,
        text: raw,
        speaker: explicit ? single.id : '',
        suggestion: explicit ? undefined : single?.id,
        issue: explicit
          ? undefined
          : candidates.length > 1
            ? '上下文出现多个可能的说话人'
            : '引语缺少明确署名，请对照前后文',
      });
    }
  }
  return lines;
};

/**
 * 按原句位置改派，保留同名或重复台词之间的差异。
 */
export const assignLines = (lines: readonly ScriptLine[], starts: readonly number[], speaker: string): ScriptLine[] => {
  const selection = new Set(starts);
  return lines.map((line) =>
    selection.has(line.start)
      ? {
          ...line,
          speaker,
          kind: assignLineKind(line.kind, speaker),
          candidate: undefined,
          candidateRev: undefined,
          issue: undefined,
          suggestion: undefined,
          checked: true,
        }
      : line
  );
};

/**
 * 在原文光标位置拆开混合台词。原句之前和之后的非朗读范围各自保留，避免遗漏或重复。
 */
export const splitLine = (line: ScriptLine, offset: number, first: string, second: string): ScriptLine[] => {
  if (!first || !second || !canSplitLine(line.text, offset)) return [];
  const before = line.excluded?.filter((item) => item.end <= line.start);
  const after = line.excluded?.filter((item) => item.start >= line.start + line.text.length);
  return [
    {
      start: line.start,
      text: line.text.slice(0, offset),
      speaker: first,
      kind: assignLineKind(line.kind, first),
      checked: true,
      ...(before?.length && { excluded: before }),
    },
    {
      start: line.start + offset,
      text: line.text.slice(offset),
      speaker: second,
      kind: assignLineKind(line.kind, second),
      checked: true,
      ...(after?.length && { excluded: after }),
    },
  ];
};

/**
 * 逐句记录归属与音色，改派或换声后需要重新确认。
 */
export const voiceSnapshot = (lines: readonly ScriptLine[], speakers: readonly StudioSpeaker[]): string => {
  const voices = new Map(speakers.map((item) => [item.id, item.voiceId]));
  return JSON.stringify(lines.map(({ start, speaker }) => [start, speaker, voices.get(speaker)]));
};
