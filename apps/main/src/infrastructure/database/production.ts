import type { DatabaseSync } from 'node:sqlite';
import { canSplitLine, findAuthorNote, validSpokenText } from '@soundripple/shared';
import type { LineRange, ProductionLine, ProductionTarget } from '@soundripple/shared';
import type { ProductionVoice } from '@/types';
import { verifyCast } from './casting';
import { readPreparation } from './review';

// 保留句和明确删除的句子共同覆盖原始剧本，不能把引号、署名重新带进朗读范围。
// 旧版本地分句没有原始剧本，仍只允许区间之间跳过空白。
const readLines = (
  db: DatabaseSync,
  { episodeId, scriptRev }: ProductionTarget,
  body: string,
  ranges: LineRange[]
): ProductionLine[] => {
  const original = db
    .prepare(
      `SELECT start_offset AS start,end_offset AS end FROM script_lines
      WHERE episode_id=? AND script_rev=? ORDER BY ordinal`
    )
    .all(episodeId, scriptRev);
  const invalid = () => new Error('台词范围已变化，请重新核对原稿');
  // 旧版剧本仍保存附言的原始行。仅当末句标记与当前原稿复核一致时允许略过这些行。
  const last = ranges.at(-1);
  const note = last?.excluded?.find((item) => item.reason === 'author-note');
  if (note && last) {
    if (!scriptRev || last.end > note.start || note.end !== body.length || findAuthorNote(body)?.start !== note.start)
      throw invalid();
    while (original.length && Number(original[original.length - 1].start) >= note.start) original.pop();
  }
  let index = 0;
  let cursor = 0;
  const legacy = !scriptRev ? new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(body) : undefined;
  const consume = ({ start, end }: Pick<LineRange, 'start' | 'end'>) => {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < cursor ||
      end <= start ||
      end > body.length ||
      !body.slice(start, end).trim()
    )
      throw invalid();
    if (legacy) {
      if (
        body.slice(cursor, start).trim() ||
        legacy.containing(start)?.index !== start ||
        (end < body.length && legacy.containing(end)?.index !== end)
      )
        throw invalid();
    } else {
      const row = original[index];
      if (!row || start !== Math.max(cursor, Number(row.start)) || end > Number(row.end)) throw invalid();
      if (end === row.end) index++;
      else if (!canSplitLine(body.slice(start, Number(row.end)), end - start)) throw invalid();
    }
    cursor = end;
  };
  const lines = ranges.map((line) => {
    const { start, end, speaker, kind, issue, candidate } = line;
    if (!speaker || issue || candidate) throw new Error('请重新确认台词归属');
    // 已删的首句可能挂在后一句上，其余删除项在保留句之后。严格按原文顺序校验。
    const deleted = line.excluded?.filter((item) => item.reason === 'deleted') ?? [];
    let next = 0;
    while (next < deleted.length && deleted[next].start < start) consume(deleted[next++]);
    consume(line);
    while (next < deleted.length) consume(deleted[next++]);
    if (line.spokenText !== undefined && !validSpokenText(line.spokenText)) throw invalid();
    return { speaker, text: line.spokenText ?? body.slice(start, end), kind };
  });
  if (!lines.length || index !== original.length || (!scriptRev && body.slice(cursor).trim())) throw invalid();
  return lines;
};

// 按本剧角色创建顺序取本集用到的版本，旁白排首位。共用音色的人物仍各自保留角色标识。
const readCast = (db: DatabaseSync, id: string, voices: string): ProductionVoice[] =>
  db
    .prepare(
      `SELECT json_extract(b.value,'$[0]') AS speaker,c.name,v.id AS version,v.voice_id,
      s.name AS voice_name,v.origin,v.speaker_id,v.file_id
    FROM json_each(?) b JOIN voice_versions v ON v.id=json_extract(b.value,'$[1]')
    JOIN voices s ON s.id=v.voice_id
    LEFT JOIN characters c ON c.id=json_extract(b.value,'$[0]') AND c.drama_id=? AND c.archived_at IS NULL
    ORDER BY c.rowid`
    )
    .all(voices, id)
    .map((row): ProductionVoice => {
      const isSystem = row.origin === 'system';
      const key = isSystem ? row.speaker_id : row.file_id;
      const name = row.speaker === '@narrator' ? '旁白' : row.name;
      if (
        typeof name !== 'string' ||
        typeof key !== 'string' ||
        !(isSystem ? /^[\w-]{1,160}$/ : /^file-v-[\w-]+$/).test(key)
      )
        throw new Error('请核对本集角色和音色');
      return {
        id: String(row.speaker),
        name,
        version: String(row.version),
        voiceId: String(row.voice_id),
        voiceName: String(row.voice_name),
        source: isSystem ? 'system' : 'clone',
        reference: (isSystem ? 'speaker://' : 'file://') + key,
      };
    });

/**
 * 在工作区线程按本次打开的剧集版本重建已确认的朗读稿，核对承载声音的实际版本与当前项目授权。
 * 只读取本地记录，不创建任务或改变确认状态。历史模拟完成只保留校对价值，不代表存在录音。
 * 返回的版本号与云端引用仅供主进程编排使用，不能随预览传至页面。
 */
export const readProductionInput = (
  db: DatabaseSync,
  target: ProductionTarget,
  scope: string,
  systemIds: readonly string[],
  allowedTask?: string
): { lines: ProductionLine[]; cast: ProductionVoice[] } => {
  const { id, episodeId, sourceRev, scriptRev, reviewRev } = target;
  const row = db
    .prepare(
      `SELECT e.preparation_json,json_extract(e.preparation_json,'$.voices') AS voices,s.body
    FROM episodes e JOIN dramas d ON d.id=e.drama_id AND d.archived_at IS NULL
    JOIN episode_sources s ON s.episode_id=e.id AND s.rev=e.source_rev
    WHERE e.drama_id=? AND e.id=? AND e.source_rev=?
      AND ?=(SELECT coalesce(max(rev),0) FROM scripts WHERE episode_id=e.id AND source_rev=e.source_rev AND completed_at IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM tasks WHERE episode_id=e.id AND id<>? AND status NOT IN ('done','cancelled'))`
    )
    .get(id, episodeId, sourceRev, scriptRev, allowedTask ?? '');
  if (!row?.preparation_json || typeof row.voices !== 'string') throw new Error('请核对本集剧本及未结束的任务');
  const current = readPreparation(db, id, episodeId, String(row.preparation_json));
  if (current.stage !== 'produce' || (current.scriptRev ?? 0) !== scriptRev || (current.reviewRev ?? 0) !== reviewRev)
    throw new Error('本集台词或音色已变化，请重新核对');
  verifyCast(db, row.voices, scope, systemIds);
  const lines = readLines(db, target, String(row.body), current.lines);
  return { lines, cast: readCast(db, id, row.voices) };
};
