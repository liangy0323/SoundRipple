import type { Drama, EpisodeTask, ScriptLine, StudioSpeaker, StudioStage } from '@/types';

/**
 * 运行中的任务优先，完成或取消后由制作台实际阶段决定下一步。
 */
export const episodeAction = (stage: StudioStage, task?: EpisodeTask): string => {
  if (task?.status === 'queued') return '查看排队';
  if (task && task.status !== 'done') return '查看进度';
  if (stage === 'source') return '制作剧本';
  if (stage === 'cast') return '角色配音';
  if (stage === 'review') return '校对台词';
  if (stage === 'produce') return '进入制作';
  return '继续制作';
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
    selection.has(line.start) ? { ...line, speaker, issue: undefined, suggestion: undefined, checked: true } : line
  );
};

/**
 * 在原文光标位置拆开混合台词，不允许空句或拆开代理对。
 */
export const splitLine = (line: ScriptLine, offset: number, first: string, second: string): ScriptLine[] => {
  const head = line.text.slice(0, offset);
  const tail = line.text.slice(offset);
  if (!head.trim() || !tail.trim() || !first || !second || /[\uD800-\uDBFF]$/.test(head)) return [];
  return [
    { start: line.start, text: head, speaker: first, checked: true },
    { start: line.start + offset, text: tail, speaker: second, checked: true },
  ];
};

/**
 * 逐句记录归属与音色，改派或换声后需要重新确认。
 */
export const voiceSnapshot = (lines: readonly ScriptLine[], speakers: readonly StudioSpeaker[]): string => {
  const voices = new Map(speakers.map((item) => [item.id, item.voiceId]));
  return JSON.stringify(lines.map(({ start, speaker }) => [start, speaker, voices.get(speaker)]));
};
