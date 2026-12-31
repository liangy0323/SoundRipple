import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { LineRange, StudioTask, TaskControl, TaskSnapshot, TaskStart, TaskTarget } from '@soundripple/shared';
import { directorTarget, scriptLines } from './scripts';

/**
 * 快照只带进度和目标，不包含台词、文件内容或分句明细。
 */
export const snapshot = (db: DatabaseSync): TaskSnapshot => {
  const revision =
    Number(db.prepare('SELECT sum(seq) AS n FROM tasks').get()?.n) +
    Number(db.prepare('SELECT sum(seq) AS n FROM export_jobs').get()?.n);
  const rows = db
    .prepare(
      `SELECT t.id, drama_id AS dramaId, episode_id AS episodeId,input_version AS sourceRev,
    kind AS mode,s.phase,status,run_no AS run,reason,coalesce(json_extract(checkpoint_json,'$.progress'),0) AS progress,
    coalesce(json_extract(checkpoint_json,'$.lineCount'),0) AS lineCount,
    json_extract(checkpoint_json,'$.activity') AS activity,
    json_extract(checkpoint_json,'$.recording') AS production
    FROM tasks t JOIN task_steps s ON s.task_id=t.id AND step_no=1
    WHERE hidden_at IS NULL AND status<>'cancelled' ORDER BY s.ready_at,t.rowid`
    )
    .all();
  const tasks = rows.map(({ phase, production, activity, ...row }) => {
    if (phase === 'production') return { ...row, recording: JSON.parse(String(production)) };
    if (phase === 'direct' && activity && row.status === 'running')
      return { ...row, directed: true, activity: JSON.parse(String(activity)) };
    return phase === 'direct' ? { ...row, directed: true } : row;
  });
  const deliveries = db
    .prepare(
      `SELECT j.id,j.status,j.reason,j.progress,j.filename,j.master_id AS masterId,
    t.drama_id AS dramaId,t.episode_id AS episodeId,t.input_version AS sourceRev
    FROM export_jobs j JOIN masters m ON m.id=j.master_id JOIN tasks t ON t.id=m.task_id
    WHERE j.hidden_at IS NULL AND j.status<>'cancelled' ORDER BY j.rowid`
    )
    .all()
    .map(({ filename, masterId, ...task }) => ({
      ...task,
      mode: 'export',
      run: 0,
      lineCount: 0,
      delivery: { filename, masterId },
    }));
  return { revision, tasks: [...tasks, ...deliveries] as unknown as StudioTask[] };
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
  const prepared = JSON.parse(String(row.preparation_json));
  const lines = scriptLines(db, target.episodeId, prepared);
  if (prepared.scriptRev && lines.length) lines[0].scriptRev = prepared.scriptRev;
  return lines;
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
export const enqueue = (db: DatabaseSync, input: TaskStart, scope?: string): string | undefined => {
  validateTarget(input);
  const { operationId, dramaId, episodeId, mode, sourceRev } = input;
  if (input.director && (!scope || mode !== 'prepare')) throw new Error('未确认编导模型');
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
      `SELECT e.source_rev,e.preparation_json FROM episodes e JOIN dramas d ON d.id=e.drama_id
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
  if (mode === 'prepare' && !input.director && episode.preparation_json) return;
  if (
    !input.recording &&
    db
      .prepare(
        "SELECT 1 FROM attempts a JOIN tasks t ON t.id=a.task_id WHERE t.episode_id=? AND a.charge_key IS NOT NULL AND a.state IN ('sending','unknown') AND a.retry_confirmed_at IS NULL AND t.kind=?"
      )
      .get(episodeId, mode)
  )
    throw new Error('该集存在尚未核对的请求');
  let payload = input.director && scope ? directorTarget(db, dramaId, scope) : '{}';
  if (input.recording) {
    const { scriptRev, reviewRev } = input.recording;
    payload = JSON.stringify({ scriptRev, reviewRev });
  } else if (mode === 'record') {
    // 模拟录制也只消费经确认的库内版本。页面传来的区间只用于比对，不能改写校对结果。
    if (!episode.preparation_json || !Array.isArray(input.lines) || !input.lines.length)
      throw new Error('未完成台词校对');
    const { lines, voices, scriptRev, reviewRev } = JSON.parse(String(episode.preparation_json));
    if (
      !voices ||
      !Array.isArray(lines) ||
      input.lines.length !== lines.length ||
      voices !== castVersions(db, dramaId, lines)
    )
      throw new Error('请重新确认台词归属和音色');
    for (const [index, line] of lines.entries()) {
      const inputLine = input.lines[index];
      if (
        !inputLine ||
        !line.speaker ||
        line.issue ||
        inputLine.start !== line.start ||
        inputLine.end !== line.end ||
        inputLine.speaker !== line.speaker
      )
        throw new Error('台词与已确认的版本不一致');
    }
    payload = JSON.stringify({ lines, voices, scriptRev, reviewRev });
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
    input.recording ? 'production' : input.director ? 'direct' : mode === 'prepare' ? 'parse' : 'simulate',
    mode,
    tail(db)
  );
  db.prepare('UPDATE episodes SET last_edit_at=? WHERE id=?').run(now, episodeId);
  db.prepare('UPDATE dramas SET edited_at=? WHERE id=?').run(now, dramaId);
  return id;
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
  db.prepare(
    `UPDATE task_steps SET state=?,ready_at=coalesce(?,ready_at),
    checkpoint_json=CASE WHEN phase='direct' THEN json_remove(checkpoint_json,'$.activity') ELSE checkpoint_json END
    WHERE task_id=? AND step_no=1`
  ).run(state, status === 'queued' ? tail(db) : null, id);
  if (status === 'cancelled')
    db.prepare("UPDATE task_steps SET state='cancelled' WHERE task_id=? AND step_no>1 AND state<>'done'").run(id);
  db.prepare(
    'UPDATE tasks SET status=?,stop_action=NULL,reason=?,seq=seq+1,updated_at=?,run_no=run_no+? WHERE id=?'
  ).run(
    status,
    reason,
    now,
    Number(status === 'queued' && !db.prepare('SELECT 1 FROM plans WHERE task_id=?').get(id)),
    id
  );
};

/**
 * 旧轮次、重复动作与终态指令不再改变结果。
 */
export const control = (db: DatabaseSync, input: TaskControl): void => {
  const { id, run, action } = input;
  if (!key(id) || !Number.isSafeInteger(run) || !['pause', 'cancel', 'resume', 'retry'].includes(action))
    throw new Error('控制指令无效');
  const task = db.prepare('SELECT status,run_no FROM tasks WHERE id=?').get(id);
  // 本地导出重试要重新选择目标，不能沿用上次的文件写入授权。
  if (!task && action === 'cancel' && run === 0)
    db.prepare(
      "UPDATE export_jobs SET status='cancelled',seq=seq+1 WHERE id=? AND status IN ('queued','running','failed')"
    ).run(id);
  if (!task || task.run_no !== run || ['done', 'cancelled', 'stopping'].includes(String(task.status))) return;
  if (action === 'resume' || action === 'retry') {
    if (db.prepare('SELECT 1 FROM plans WHERE task_id=?').get(id)) throw new Error('请重新核对剩余录制范围');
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
  db.prepare(
    `UPDATE export_jobs SET hidden_at=?,seq=seq+1,status=CASE WHEN status='done' THEN 'done' ELSE 'cancelled' END
    WHERE hidden_at IS NULL AND master_id IN (SELECT m.id FROM masters m JOIN tasks t ON t.id=m.task_id WHERE t.drama_id=?)`
  ).run(Date.now(), dramaId);
  for (const row of db
    .prepare("SELECT id FROM tasks WHERE drama_id=? AND status NOT IN ('done','cancelled')")
    .all(dramaId))
    settle(db, String(row.id), 'cancelled');
  db.prepare('UPDATE tasks SET hidden_at=?,seq=seq+1 WHERE drama_id=? AND hidden_at IS NULL').run(Date.now(), dramaId);
};

/**
 * 已确认的外发权限仅限本次运行，重启时连尚未派发的编导任务也等待手动继续。
 */
export const recover = (db: DatabaseSync): void => {
  db.prepare(
    "UPDATE export_jobs SET status='failed',reason='EXPORT_INTERRUPTED',seq=seq+1 WHERE status IN ('queued','running')"
  ).run();
  // 包括已归档或取消的在途任务，不能让旧的发送意图因为隐藏面板而消失。
  db.prepare("UPDATE attempts SET state='unknown' WHERE charge_key IS NOT NULL AND state='sending'").run();
  for (const row of db
    .prepare(
      `SELECT id,status,stop_action,phase FROM tasks JOIN task_steps ON task_id=id AND step_no=1
      WHERE status IN ('running','stopping') OR (status='queued' AND phase IN ('direct','production'))`
    )
    .all()) {
    const id = String(row.id);
    if (
      db
        .prepare("SELECT 1 FROM attempts WHERE task_id=? AND charge_key IS NOT NULL AND state IN ('sending','unknown')")
        .get(id)
    ) {
      settle(db, id, 'blocked', 'RECEIPT_UNKNOWN');
    } else if (row.status === 'stopping') settle(db, id, row.stop_action === 'pause' ? 'paused' : 'cancelled');
    else if (row.phase === 'direct') settle(db, id, 'paused', 'DIRECTOR_INTERRUPTED');
    else if (row.phase === 'production') {
      const next = db
        .prepare('SELECT attempt_id FROM segments WHERE task_id=? AND asset_id IS NULL ORDER BY step_no LIMIT 1')
        .get(id);
      if (next && !next.attempt_id) settle(db, id, 'paused', 'RECORDING_INTERRUPTED');
      else if (row.status === 'running') settle(db, id, 'queued');
    } else settle(db, id, 'queued', 'INTERRUPTED');
  }
};
