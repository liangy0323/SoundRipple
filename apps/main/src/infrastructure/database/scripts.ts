import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CastCandidate, LineRange, StudioTask } from '@soundripple/shared';
import { UNLINKED_CHARACTER } from '@/constants';
import { findAuthorNote } from '@soundripple/shared';
import type { DirectorInput, DirectorResult } from '@/types';

const cast = (db: DatabaseSync, id: string): DirectorInput['characters'] =>
  db
    .prepare(
      `SELECT id,name,coalesce(description,'') AS description FROM characters
    WHERE drama_id=? AND archived_at IS NULL ORDER BY id`
    )
    .all(id) as unknown as DirectorInput['characters'];

const identity = (characters: DirectorInput['characters']): string =>
  createHash('sha256').update(JSON.stringify(characters)).digest('hex');

/**
 * 任务只保存本次模型和角色资料的摘要。音色变更不影响文本分析。
 */
export const directorTarget = (db: DatabaseSync, dramaId: string, scope: string): string =>
  JSON.stringify({ scope, cast: identity(cast(db, dramaId)) });

/**
 * 只从所属单集和已提交的检查点恢复。角色资料发生变化时不再发送后续原文。
 */
export const directorBlock = (db: DatabaseSync, task: StudioTask): { scope: string; input: DirectorInput } => {
  const row = db
    .prepare(
      `SELECT src.body,t.input_json,s.checkpoint_json FROM tasks t
    JOIN task_steps s ON s.task_id=t.id AND s.step_no=1
    JOIN episode_sources src ON src.episode_id=t.episode_id AND src.rev=t.input_version
    WHERE t.id=? AND t.run_no=? AND t.status='running' AND s.phase='direct'`
    )
    .get(task.id, task.run);
  if (!row) throw new Error('DIRECTOR_INTERRUPTED');
  const characters = cast(db, task.dramaId);
  const target = JSON.parse(String(row.input_json));
  if (target.cast !== identity(characters)) throw new Error('DIRECTOR_CHANGED');
  const offset = Number(JSON.parse(String(row.checkpoint_json ?? '{}')).offset ?? 0);
  return { scope: String(target.scope), input: { source: String(row.body), offset, characters } };
};

// 子进程已把两份标注映射到原文。入库前独立检查区间连续性和角色归属，防止跨块覆盖。
const validateBlock = ({ source, offset, characters }: DirectorInput, { end, lines }: DirectorResult): void => {
  const roles = new Set(['@narrator', ...characters.map((item) => item.id)]);
  const names = new Set(['旁白', ...characters.map((item) => item.name)]);
  const invalid = () => new Error('DIRECTOR_RESPONSE');
  if (!lines.length || !Number.isSafeInteger(end) || end <= offset || end > source.length) throw invalid();
  let cursor = offset;
  const consume = (item: { start: number; end: number }) => {
    if (item.start !== cursor || !Number.isSafeInteger(item.end) || item.end <= cursor || item.end > end)
      throw invalid();
    const left = source.charCodeAt(item.end - 1);
    if ((left >= 0xd800 && left <= 0xdbff) || (left === 13 && source[item.end] === '\n')) throw invalid();
    cursor = item.end;
  };
  for (const line of lines) {
    if (
      !line.kind ||
      (line.speaker ? !roles.has(line.speaker) : !line.issue) ||
      (line.suggestion && !roles.has(line.suggestion)) ||
      !source.slice(line.start, line.end).trim()
    )
      throw invalid();
    const skipped = line.excluded ?? [];
    for (const item of skipped) {
      const value = source.slice(item.start, item.end);
      if (item.reason === 'spacing' && !value.trim()) continue;
      if (item.reason === 'quote' && /^[“”「」『』"]$/u.test(value)) continue;
      if (item.reason === 'author-note' && item.end === source.length && findAuthorNote(source)?.start === item.start)
        continue;
      if (item.reason === 'label' && /[：:]$/u.test(value)) {
        const name = value.slice(0, -1);
        if (names.has(name) || (name && name === line.candidate && line.kind !== 'narration')) continue;
      }
      throw invalid();
    }
    for (const item of skipped) if (item.start < line.start) consume(item);
    consume(line);
    for (const item of skipped) if (item.start >= line.start) consume(item);
  }
  if (cursor !== end) throw invalid();
};

/**
 * 在领取轮次仍有效的短事务内追加本块。最后一块通过后再发布整集，旧版仍可追溯。
 */
export const appendScriptBlock = (db: DatabaseSync, task: StudioTask, result: DirectorResult): boolean => {
  const { input } = directorBlock(db, task);
  validateBlock(input, result);
  const now = Date.now();
  if (!input.offset) {
    db.prepare(
      `INSERT INTO scripts(episode_id,rev,source_rev,task_id,created_at)
      SELECT ?,coalesce(max(rev),0)+1,?,?,? FROM scripts WHERE episode_id=?`
    ).run(task.episodeId, task.sourceRev, task.id, now, task.episodeId);
  }
  const script = db.prepare('SELECT rev FROM scripts WHERE task_id=? AND completed_at IS NULL').get(task.id);
  if (!script) throw new Error('DIRECTOR_INTERRUPTED');
  const revision = Number(script.rev);
  let count = task.lineCount;
  const insert = db.prepare(`INSERT INTO script_lines(drama_id,episode_id,script_rev,ordinal,start_offset,end_offset,
    kind,speaker,character_id,candidate,suggestion,issue,excluded) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const line of result.lines) {
    const speaker = line.speaker === '@narrator' ? 'narrator' : line.speaker ? 'character' : 'unknown';
    insert.run(
      task.dramaId,
      task.episodeId,
      revision,
      ++count,
      line.start,
      line.end,
      line.kind!,
      speaker,
      speaker === 'character' ? line.speaker : null,
      line.candidate ?? null,
      line.suggestion ?? null,
      line.issue ?? null,
      line.excluded ? JSON.stringify(line.excluded) : null
    );
  }
  const progress = Math.floor((100 * result.end) / input.source.length);
  db.prepare('UPDATE task_steps SET checkpoint_json=? WHERE task_id=? AND step_no=1').run(
    JSON.stringify({ progress, offset: result.end, lineCount: count }),
    task.id
  );
  if (result.end < input.source.length) {
    db.prepare('UPDATE tasks SET seq=seq+1,updated_at=? WHERE id=?').run(now, task.id);
    return false;
  }
  db.prepare('UPDATE scripts SET completed_at=? WHERE task_id=?').run(now, task.id);
  db.prepare('UPDATE episodes SET preparation_json=? WHERE id=? AND source_rev=?').run(
    JSON.stringify({ scriptRev: revision, keepFullSource: true }),
    task.episodeId,
    task.sourceRev
  );
  return true;
};

/**
 * 旧版分句及模拟制作的校对稿仍从原字段读取，正式分析按单集版本和句序还原。
 */
export const scriptLines = (
  db: DatabaseSync,
  episodeId: string,
  prepared: { keepFullSource?: boolean; lines?: LineRange[]; scriptRev?: number; links?: [string, string][] }
): LineRange[] => {
  if (prepared.lines) return prepared.lines;
  if (!prepared.scriptRev) throw new Error('剧本版本缺失');
  const rows = db
    .prepare(
      `SELECT l.*,CASE WHEN l.ordinal=1 THEN src.body END AS source FROM script_lines l
    JOIN scripts s ON s.episode_id=l.episode_id AND s.rev=l.script_rev
    JOIN episodes e ON e.id=s.episode_id AND e.source_rev=s.source_rev
    JOIN episode_sources src ON src.episode_id=e.id AND src.rev=s.source_rev
    WHERE l.episode_id=? AND l.script_rev=? AND s.completed_at IS NOT NULL ORDER BY ordinal`
    )
    .all(episodeId, prepared.scriptRev);
  if (!rows.length) throw new Error('剧本尚未完成');
  const links = new Map(prepared.links);
  const lines = rows.map((row) => {
    const line: LineRange = {
      start: Number(row.start_offset),
      end: Number(row.end_offset),
      speaker: row.speaker === 'narrator' ? '@narrator' : String(row.character_id ?? ''),
      kind: row.kind as LineRange['kind'],
      ...(row.issue ? { issue: String(row.issue) } : {}),
      ...(row.suggestion ? { suggestion: String(row.suggestion) } : {}),
      ...(row.candidate ? { candidate: String(row.candidate), candidateRev: prepared.scriptRev } : {}),
      ...(row.excluded ? { excluded: JSON.parse(String(row.excluded)) } : {}),
    };
    const speaker = line.candidate && links.get(line.candidate);
    return speaker ? linkedLine(line, speaker) : line;
  });
  // 新稿严格沿用用户在原稿确认页保留的行。
  if (prepared.keepFullSource) return lines;
  // 旧稿可能把同一段附言拆成便条、作者对白和分隔线。只调整尚未校对的读取结果，
  // 不修改原始分析行，不覆盖已保存的人工校对快照。
  return omitAuthorNote(String(rows[0].source), lines);
};

/**
 * 仅当附言独占末尾几句时略过。旧句的缩进可能属于附言前的空白标记，单独保留。
 * 不改传入的台词，人工操作可直接用原数组撤销。
 */
export const omitAuthorNote = (source: string, lines: LineRange[]): LineRange[] => {
  const note = findAuthorNote(source);
  if (!note) return lines;
  const first = lines.findIndex((line) => line.start >= note.start);
  if (first < 1) return lines;
  const last = lines[first - 1];
  // 附言中已手动删除的前几句会挂在正文末句上，由整段附言标记一并替代。
  const excluded = (last.excluded ?? []).filter((item) => item.start < note.start);
  const end = Math.max(last.end, ...excluded.map((item) => item.end));
  if (end > note.start || source.slice(end, note.start).trim()) return lines;
  if (end < note.start) excluded.push({ start: end, end: note.start, reason: 'spacing' });
  excluded.push(note);
  return [...lines.slice(0, first - 1), { ...last, excluded }];
};

// 选角解决的是缺少角色，编导对说话人、表达类型或分界的其他疑问要留到台词校对。
const linkedLine = (line: LineRange, speaker: string): LineRange => {
  const result = { ...line, speaker };
  delete result.candidate;
  delete result.candidateRev;
  if (result.issue === UNLINKED_CHARACTER) delete result.issue;
  return result;
};

/**
 * 与新建角色共享事务。保留编导原始判断，另存本集该版剧本的选角关系。
 */
export const linkCandidate = (
  db: DatabaseSync,
  dramaId: string,
  candidate: CastCandidate,
  speaker: string
): LineRange[] => {
  const { episodeId, scriptRev, name } = candidate;
  const row = db
    .prepare(
      `SELECT e.preparation_json FROM episodes e
    JOIN characters c ON c.drama_id=e.drama_id AND c.id=? AND c.archived_at IS NULL
    WHERE e.drama_id=? AND e.id=? AND NOT EXISTS (
      SELECT 1 FROM tasks WHERE episode_id=e.id AND status NOT IN ('done','cancelled')
    )`
    )
    .get(speaker, dramaId, episodeId);
  if (!row?.preparation_json) throw new Error('请检查本集剧本与角色');
  const prepared = JSON.parse(String(row.preparation_json));
  if (prepared.scriptRev !== scriptRev || prepared.lines) throw new Error('本集剧本已变化');
  const linked = scriptLines(db, episodeId, prepared)
    .filter((line) => !line.speaker && line.candidate === name)
    .map((line) => linkedLine(line, speaker));
  if (!linked.length) throw new Error('本集候选角色已变化');
  prepared.links = [...(prepared.links ?? []), [name, speaker]];
  db.prepare('UPDATE episodes SET preparation_json=? WHERE id=?').run(JSON.stringify(prepared), episodeId);
  return linked;
};
