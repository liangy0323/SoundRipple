import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { LineRange, StudioTask, TaskControl, TaskSnapshot, TaskStart, TaskTarget } from '@soundripple/shared';

/**
 * 快照只带进度和目标，不包含台词、文件内容或分句明细。
 */
export const snapshot = (db: DatabaseSync): TaskSnapshot => {
  const revision = Number(db.prepare('SELECT sum(seq) AS n FROM tasks').get()?.n);
  const rows = db
    .prepare(
      `SELECT t.id, drama_id AS dramaId, episode_id AS episodeId,input_version AS sourceRev,
    kind AS mode,status,run_no AS run,reason,coalesce(json_extract(checkpoint_json,'$.progress'),0) AS progress,
    coalesce(json_extract(checkpoint_json,'$.lineCount'),0) AS lineCount
    FROM tasks t JOIN task_steps s ON s.task_id=t.id AND step_no=1
    WHERE hidden_at IS NULL AND status<>'cancelled' ORDER BY s.ready_at,t.rowid`
    )
    .all();
  return { revision, tasks: rows as unknown as StudioTask[] };
};

const key = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && !value.includes('\0') && value.length <= 128;
const validateTarget = (target: TaskTarget): void => {
  if (
    !key(target.dramaId) ||
    !key(target.episodeId) ||
    !Number.isSafeInteger(target.sourceRev) ||
    (target.mode !== 'prepare' && target.mode !== 'record')
  )
    throw new Error('任务目标无效');
};

/**
 * 只读当前版本，已清理任务的分析结果也可继续使用。
 */
export const readResult = (db: DatabaseSync, target: TaskTarget): LineRange[] => {
  validateTarget(target);
  const row = db
    .prepare(
      `SELECT preparation_json FROM episodes e JOIN dramas d ON d.id=e.drama_id
    WHERE e.drama_id=? AND e.id=? AND source_rev=? AND d.archived_at IS NULL`
    )
    .get(target.dramaId, target.episodeId, target.sourceRev);
  if (!row?.preparation_json) throw new Error('当前版本未完成分析');
  return JSON.parse(String(row.preparation_json)).lines;
};

/**
 * 仅冻结这一集使用到的配音版本。
 */
export const castVersions = (db: DatabaseSync, id: string, lines: LineRange[]): string => {
  const people = db
    .prepare(
      `SELECT id, voice_version_id AS version FROM characters WHERE drama_id=? AND archived_at IS NULL
    UNION ALL SELECT '@narrator',narrator_version_id FROM dramas WHERE id=?`
    )
    .all(id, id);
  const cast = new Map(people.map((row) => [row.id, row.version]));
  return JSON.stringify([...new Set(lines.map((line) => line.speaker))].map((speaker) => [speaker, cast.get(speaker)]));
};

/**
 * 同一毫秒内恢复也排到当前队尾。
 */
const tail = (db: DatabaseSync): number =>
  Math.max(
    Date.now(),
    Number(db.prepare("SELECT max(ready_at) AS t FROM task_steps WHERE state='ready'").get()?.t) + 1
  );

/**
 * 业务版本和操作编号双重去重。只接受主进程已保存的原稿。
 */
export const enqueue = (db: DatabaseSync, input: TaskStart): void => {
  validateTarget(input);
  const { operationId, dramaId, episodeId, mode, sourceRev } = input;
  if (!key(operationId)) throw new Error('操作编号无效');
  const replay = db.prepare('SELECT * FROM tasks WHERE operation_id=?').get(operationId);
  if (replay) {
    if (
      replay.episode_id !== episodeId ||
      replay.drama_id !== dramaId ||
      replay.kind !== mode ||
      replay.input_version !== sourceRev
    )
      throw new Error('操作编号冲突');
    return;
  }
  const episode = db
    .prepare(
      `SELECT e.source_rev,e.preparation_json, s.body FROM episodes e JOIN dramas d ON d.id=e.drama_id
    JOIN episode_sources s ON s.episode_id=e.id AND s.rev=e.source_rev
    WHERE e.drama_id=? AND e.id=? AND d.archived_at IS NULL`
    )
    .get(dramaId, episodeId);
  if (!episode || episode.source_rev !== sourceRev) throw new Error('原稿版本失效');
  const active = db
    .prepare("SELECT kind FROM tasks WHERE episode_id=? AND status NOT IN ('done','cancelled')")
    .get(episodeId);
  if (active) {
    if (active.kind !== mode) throw new Error('该集有其他任务');
    return;
  }
  if (mode === 'prepare' && episode.preparation_json) return;
  if (
    db
      .prepare(
        "SELECT 1 FROM attempts a JOIN tasks t ON t.id=a.task_id WHERE t.episode_id=? AND a.charge_key IS NOT NULL AND a.state IN ('sending','unknown')"
      )
      .get(episodeId)
  )
    throw new Error('该集存在尚未核对的请求');
  let payload = '{}';
  if (mode === 'record') {
    const text = String(episode.body);
    if (!episode.preparation_json || !Array.isArray(input.lines) || !input.lines.length)
      throw new Error('未完成台词校对');
    let offset = 0;
    const lines = input.lines.map(({ start, end, speaker }) => {
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < offset ||
        end <= start ||
        end > text.length ||
        !key(speaker) ||
        text.slice(offset, start).trim() ||
        !text.slice(start, end).trim()
      )
        throw new Error('台词区间无效');
      offset = end;
      return { start, end, speaker };
    });
    const voices = castVersions(db, dramaId, lines);
    if (text.slice(offset).trim() || JSON.parse(voices).some((pair: unknown[]) => !pair[1]))
      throw new Error('台词或选声不完整');
    payload = JSON.stringify({ lines, voices });
    db.prepare('UPDATE episodes SET preparation_json=? WHERE id=?').run(payload, episodeId);
  }
  const id = randomUUID();
  const now = Date.now();
  db.prepare("UPDATE tasks SET hidden_at=?,seq=seq+1 WHERE episode_id=? AND status='done' AND hidden_at IS NULL").run(
    now,
    episodeId
  );
  db.prepare(
    `INSERT INTO tasks(id,operation_id,kind,drama_id,episode_id,input_version,input_json,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,'queued',?,?)`
  ).run(id, operationId, mode, dramaId, episodeId, sourceRev, payload, now, now);
  db.prepare("INSERT INTO task_steps(task_id,step_no,phase,lane,state,ready_at) VALUES(?,1,?,?,'ready',?)").run(
    id,
    mode === 'prepare' ? 'parse' : 'simulate',
    mode,
    tail(db)
  );
  db.prepare('UPDATE episodes SET last_edit_at=? WHERE id=?').run(now, episodeId);
  db.prepare('UPDATE dramas SET edited_at=? WHERE id=?').run(now, dramaId);
};

/**
 * 结束一次本地执行，先结算尝试再释放资源。
 */
export const settle = (
  db: DatabaseSync,
  id: string,
  status: 'paused' | 'cancelled' | 'failed' | 'blocked' | 'done' | 'queued',
  reason: string | null = null
): void => {
  const now = Date.now();
  const attempt =
    status === 'done'
      ? 'succeeded'
      : status === 'failed' || status === 'queued' || status === 'blocked'
        ? 'failed'
        : 'cancelled';
  db.prepare(
    "UPDATE attempts SET state=?,error_code=?,updated_at=? WHERE task_id=? AND state='sending' AND charge_key IS NULL"
  ).run(attempt, reason, now, id);
  const state =
    status === 'queued' ? 'ready' : status === 'paused' ? 'waiting' : status === 'failed' ? 'blocked' : status;
  db.prepare('UPDATE task_steps SET state=?,ready_at=coalesce(?,ready_at) WHERE task_id=?').run(
    state,
    status === 'queued' ? tail(db) : null,
    id
  );
  db.prepare(
    'UPDATE tasks SET status=?,stop_action=NULL,reason=?,seq=seq+1,updated_at=?,run_no=run_no+? WHERE id=?'
  ).run(status, reason, now, Number(status === 'queued'), id);
};

/**
 * 旧轮次、重复动作与终态指令不再改变结果。
 */
export const control = (db: DatabaseSync, input: TaskControl): void => {
  const { id, run, action } = input;
  if (!key(id) || !Number.isSafeInteger(run) || !['pause', 'cancel', 'resume', 'retry'].includes(action))
    throw new Error('控制指令无效');
  const task = db.prepare('SELECT status,run_no FROM tasks WHERE id=?').get(id);
  if (!task || task.run_no !== run || ['done', 'cancelled', 'stopping'].includes(String(task.status))) return;
  if (action === 'resume' || action === 'retry') {
    if (action === 'resume' ? task.status === 'paused' : task.status === 'failed' || task.status === 'blocked')
      settle(db, id, 'queued');
    return;
  }
  if (task.status === 'running') {
    db.prepare("UPDATE tasks SET status='stopping',stop_action=?,seq=seq+1,updated_at=? WHERE id=?").run(
      action,
      Date.now(),
      id
    );
  } else if (action === 'cancel') settle(db, id, 'cancelled');
  else if (task.status === 'queued') settle(db, id, 'paused');
};

/**
 * 归档与取消同一事务完成，本地计算失去提交权。
 */
export const cancelArchivedTasks = (db: DatabaseSync, dramaId: string): void => {
  for (const row of db
    .prepare("SELECT id FROM tasks WHERE drama_id=? AND status NOT IN ('done','cancelled')")
    .all(dramaId))
    settle(db, String(row.id), 'cancelled');
  db.prepare('UPDATE tasks SET hidden_at=?,seq=seq+1 WHERE drama_id=? AND hidden_at IS NULL').run(Date.now(), dramaId);
};

/**
 * 中断只重排安全的本地步骤，已请求的停止意图优先。
 */
export const recover = (db: DatabaseSync): void => {
  for (const row of db
    .prepare("SELECT id,status,stop_action FROM tasks WHERE status IN ('running','stopping')")
    .all()) {
    const id = String(row.id);
    if (
      db
        .prepare("SELECT 1 FROM attempts WHERE task_id=? AND charge_key IS NOT NULL AND state IN ('sending','unknown')")
        .get(id)
    ) {
      db.prepare(
        "UPDATE attempts SET state='unknown' WHERE task_id=? AND charge_key IS NOT NULL AND state='sending'"
      ).run(id);
      settle(db, id, 'blocked', 'RECEIPT_UNKNOWN');
    } else if (row.status === 'stopping') settle(db, id, row.stop_action === 'pause' ? 'paused' : 'cancelled');
    else settle(db, id, 'queued', 'INTERRUPTED');
  }
};
