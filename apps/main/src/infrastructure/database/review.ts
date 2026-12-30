import type { DatabaseSync } from 'node:sqlite';
import { assignLineKind, canSplitLine } from '@soundripple/shared';
import type { LineRange, ReviewEdit, WorkspaceCommand, WorkspacePreparation } from '@soundripple/shared';
import { verifyCast } from './casting';
import { omitAuthorNote, scriptLines } from './scripts';
import { castVersions } from './tasks';
import { isWorkspaceCommand } from './validation';

/**
 * 任务记录和校对进度分开。原版编导稿按版本读取，人工稿另存原文区间、归属和已确认的配音用词。
 * 旧模拟制作兼容原有的声音快照，换声后保留逐句结果并撤回确认。
 */
export const readPreparation = (
  db: DatabaseSync,
  id: string,
  episodeId: string,
  json: string
): WorkspacePreparation => {
  const prepared = JSON.parse(json);
  const lines = scriptLines(db, episodeId, prepared);
  const result: WorkspacePreparation = { lines, stage: prepared.reviewRev !== undefined ? 'review' : 'cast' };
  if (prepared.scriptRev) {
    result.scriptRev = prepared.scriptRev;
    result.directed = true;
  }
  if (prepared.reviewRev) result.reviewRev = prepared.reviewRev;
  if (prepared.previous) result.previous = prepared.previous;
  if (prepared.voices) {
    // 旧的 demoDone 仅表示模拟进度结束，作品库里并没有对应的成片。
    result.stage = prepared.voices === castVersions(db, id, lines) ? 'produce' : 'review';
  }
  return result;
};

/**
 * 换声后即使稍后又换回原音色，也必须重新确认。只撤回用到这名说话人的单集，
 * 不动手工校对版本、撤销记录和其他集。旧模拟制作没有校对版本，从第零版继续。
 */
export const revokeConfirmation = (db: DatabaseSync, id: string, speaker: string): void => {
  db.prepare(
    `UPDATE episodes SET preparation_json=json_remove(
      json_insert(preparation_json,'$.reviewRev',0),'$.voices','$.demoDone','$.masterId')
    WHERE drama_id=? AND preparation_json IS NOT NULL AND EXISTS (
      SELECT 1 FROM json_each(json_extract(episodes.preparation_json,'$.voices'))
      WHERE json_extract(value,'$[0]')=?
    )`
  ).run(id, speaker);
};

// 改派只消除选中句的归属疑问，其余原文标记仍由主进程持有。
const assigned = (line: LineRange, speaker: string): LineRange => {
  const result: LineRange = { start: line.start, end: line.end, speaker, checked: true };
  if (line.spokenText) result.spokenText = line.spokenText;
  if (line.kind) result.kind = assignLineKind(line.kind, speaker);
  if (line.excluded?.length) result.excluded = line.excluded;
  return result;
};

// 记录主进程实际读到的每句范围，不合并相邻删除项，以便制作时逐句核对拆分边界。
// 首部删除项交给第一句，其余交给前一句。只复制受影响的行，保留撤销快照。
const deleteLines = (lines: LineRange[], starts: number[]): LineRange[] => {
  const selected = new Set(starts);
  const kept = lines.filter((line) => !selected.has(line.start));
  if (kept.length + selected.size !== lines.length) throw new Error('待删除的台词已变化');
  if (!kept.length) throw new Error('请至少保留一句台词');

  const changes = new Map<LineRange, NonNullable<LineRange['excluded']>>();
  let anchor = kept[0];
  for (const line of lines) {
    if (!selected.has(line.start)) {
      anchor = line;
      continue;
    }
    const excluded = changes.get(anchor) ?? [...(anchor.excluded ?? [])];
    excluded.push({ start: line.start, end: line.end, reason: 'deleted' });
    for (const item of line.excluded ?? []) excluded.push(item);
    changes.set(anchor, excluded);
  }
  return kept.map((line) => {
    const excluded = changes.get(line);
    return excluded ? { ...line, excluded: excluded.sort((a, b) => a.start - b.start) } : line;
  });
};

const changeLines = (
  db: DatabaseSync,
  id: string,
  text: string,
  lines: LineRange[],
  edit: Extract<ReviewEdit, { action: 'assign' | 'split' }>
): LineRange[] => {
  const roles = db.prepare('SELECT 1 FROM characters WHERE drama_id=? AND id=? AND archived_at IS NULL');
  const requireSpeaker = (speaker: string): void => {
    if (speaker !== '@narrator' && !roles.get(id, speaker)) throw new Error('请从本剧选择说话人');
  };
  if (edit.action === 'assign') {
    requireSpeaker(edit.speaker);
    const starts = new Set(edit.starts);
    const changed = lines.map((line) => (starts.delete(line.start) ? assigned(line, edit.speaker) : line));
    if (starts.size) throw new Error('待改派的台词已变化');
    return changed;
  }
  requireSpeaker(edit.first);
  requireSpeaker(edit.second);
  const index = lines.findIndex((line) => line.start === edit.start);
  const original = lines[index];
  if (!original || original.spokenText || !canSplitLine(text.slice(original.start, original.end), edit.offset))
    throw new Error('请在原句中选择有效分界');
  const at = original.start + edit.offset;
  const left = assigned(
    { ...original, end: at, excluded: original.excluded?.filter((item) => item.end <= original.start) },
    edit.first
  );
  const right = assigned(
    { ...original, start: at, excluded: original.excluded?.filter((item) => item.start >= original.end) },
    edit.second
  );
  return [...lines.slice(0, index), left, right, ...lines.slice(index + 1)];
};

/**
 * 在同一事务内核对作品、原稿、编导稿和人工版本。保留原稿并单独记录配音稿修改，
 * 只保留最近一步撤销。确认只冻结归属和声音版本，不创建任何制作任务。
 */
export const saveReview = (
  db: DatabaseSync,
  command: Extract<WorkspaceCommand, { kind: 'review' }>,
  scope?: string,
  systemIds?: readonly string[]
): WorkspacePreparation => {
  if (!isWorkspaceCommand(command)) throw new Error('无效的台词校对操作');
  const { id, episodeId, sourceRev, scriptRev, reviewRev, edit } = command;
  const row = db
    .prepare(
      `SELECT e.preparation_json,s.body FROM episodes e JOIN episode_sources s ON s.episode_id=e.id AND s.rev=e.source_rev
    WHERE e.drama_id=? AND e.id=? AND e.source_rev=? AND NOT EXISTS (
      SELECT 1 FROM tasks t WHERE t.episode_id=e.id AND t.status NOT IN ('done','cancelled')
    )`
    )
    .get(id, episodeId, sourceRev);
  if (!row?.preparation_json) throw new Error('请检查本集原稿及未结束的任务');
  const current = readPreparation(db, id, episodeId, String(row.preparation_json));
  if ((current.scriptRev ?? 0) !== scriptRev || (current.reviewRev ?? 0) !== reviewRev)
    throw new Error('台词版本已变化');
  if (edit.action === 'open' && current.stage === 'review' && current.reviewRev) return current;
  if (edit.action !== 'open' && (current.stage === 'cast' || (edit.action === 'confirm' && current.stage !== 'review')))
    throw new Error('请先进入台词校对');
  if (!current.lines.length || current.lines.some((line) => line.candidate && !line.speaker))
    throw new Error('请先关联本集出场角色');

  let { lines, previous } = current;
  let voices: string | undefined;
  switch (edit.action) {
    case 'restore':
    case 'polish': {
      const changes =
        edit.action === 'restore'
          ? new Map([[edit.start, '']])
          : new Map(edit.changes.map(({ start, text }) => [start, text]));
      previous = lines;
      lines = lines.map((line) => {
        const text = changes.get(line.start);
        if (text === undefined) return line;
        changes.delete(line.start);
        const copy = { ...line };
        if (text && text !== String(row.body).slice(line.start, line.end)) copy.spokenText = text;
        else delete copy.spokenText;
        return copy;
      });
      if (changes.size) throw new Error('待润色的台词已变化');
      break;
    }
    case 'delete':
      if (current.stage !== 'review') throw new Error('请先进入台词校对');
      previous = lines;
      lines = deleteLines(lines, edit.starts);
      break;
    case 'skipAuthorNote':
      if (!scriptRev || current.stage !== 'review') throw new Error('请先进入台词校对');
      previous = lines;
      lines = omitAuthorNote(String(row.body), lines);
      if (lines === previous) throw new Error('未找到可略过的篇末作者附言');
      break;
    case 'assign':
    case 'split':
      previous = lines;
      lines = changeLines(db, id, String(row.body), lines, edit);
      break;
    case 'undo':
      if (!previous) throw new Error('没有可撤销的校对');
      lines = previous;
      previous = undefined;
      break;
    case 'confirm':
      if (lines.some((line) => !line.speaker || line.issue)) throw new Error('还有台词需要核对');
      voices = castVersions(db, id, lines);
      verifyCast(db, voices, scope, systemIds);
      break;
  }
  const json = JSON.stringify({ scriptRev: current.scriptRev, reviewRev: reviewRev + 1, lines, previous, voices });
  db.prepare('UPDATE episodes SET preparation_json=? WHERE id=?').run(json, episodeId);
  current.stage = voices ? 'produce' : 'review';
  current.lines = lines;
  current.reviewRev = reviewRev + 1;
  if (previous) current.previous = previous;
  else delete current.previous;
  return current;
};
