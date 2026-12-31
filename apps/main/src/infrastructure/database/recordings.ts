import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { ProductionMaster, RecordingDiagnostic, StudioTask, TaskStart } from '@soundripple/shared';
import type { ProductionVoice, RecordingPart, RecordingResult, RecordingWork } from '@/types';
import { recoverRecording, validRecording } from '@/infrastructure/audio';
import { masterTiming, segmentTiming } from './timeline';
import { transaction } from './connection';
import { enqueue, settle } from './tasks';
import { verifyCast } from './casting';

/**
 * 只使用同一输入最近的已发请求。回执可用时优先取回，文件丢失不能直接扩大付费范围。
 */
export const recordingSource = (
  db: DatabaseSync,
  root: string,
  key: string
): Pick<RecordingPart, 'action' | 'assetId' | 'attemptId' | 'risk'> => {
  const row = db
    .prepare(
      `SELECT * FROM attempts WHERE charge_key=? AND state IN ('sending','unknown','received','succeeded')
    ORDER BY created_at DESC,rowid DESC LIMIT 1`
    )
    .get(key);
  if (!row) return { action: 'record' };
  const attemptId = String(row.id);
  if (row.asset_id && root && validRecording(db, root, String(row.asset_id)))
    return { action: 'reuse', assetId: String(row.asset_id), attemptId };
  if (row.receipt_ref && row.error_code !== 'RECORDING_EXPIRED' && Date.now() - Number(row.received_at) < 86_400_000)
    return { action: 'download', attemptId };
  return { action: 'record', risk: row.receipt_ref ? '已有录音无法取回' : '上次请求结果不明' };
};

// 面板只取聚合进度。仅当本地文件就绪时才增加段数，回执另计本次已知用量。
const checkpoint = (db: DatabaseSync, id: string, master?: ProductionMaster): void => {
  const row = db
    .prepare(
      `SELECT count(*) AS total,count(asset_id) AS completed,
    coalesce(sum(CASE WHEN asset_id IS NOT NULL THEN last_line-first_line+1 END),0) AS lines
    FROM segments WHERE task_id=?`
    )
    .get(id)!;
  const durationMs = Number(db.prepare('SELECT sum(usage_ms) AS ms FROM attempts WHERE task_id=?').get(id)?.ms);
  const next = db
    .prepare(
      `SELECT s.step_no,s.first_line,s.last_line,s.request_json,a.state,a.created_at
    FROM segments s LEFT JOIN attempts a ON a.id=s.attempt_id
    WHERE s.task_id=? AND s.asset_id IS NULL ORDER BY s.step_no LIMIT 1`
    )
    .get(id);
  const completed = Number(row.completed);
  const total = Number(row.total);
  const recording: NonNullable<StudioTask['recording']> = { completed, total, durationMs, master, phase: 'merging' };
  if (next) {
    recording.phase = next.state === 'sending' ? 'recording' : next.state ? 'download' : 'waiting';
    recording.ordinal = Number(next.step_no) - 1;
    recording.firstLine = Number(next.first_line);
    recording.lastLine = Number(next.last_line);
    recording.roles = JSON.parse(String(next.request_json)).roles;
    if (next.state === 'sending') recording.since = Number(next.created_at);
  }
  const progress = master ? 100 : Math.floor((99 * completed) / total);
  const lane = recording.phase === 'merging' ? 'merge' : recording.phase === 'download' ? 'download' : 'record';
  db.prepare('UPDATE task_steps SET checkpoint_json=?,lane=? WHERE task_id=? AND step_no=1').run(
    JSON.stringify({ recording, lineCount: row.lines, progress }),
    lane,
    id
  );
  db.prepare('UPDATE tasks SET seq=seq+1,updated_at=? WHERE id=?').run(Date.now(), id);
};

/**
 * 仅由确认路径调用，原子保存新方案及逐段来源。旧任务只结束调度，保留核账证据。
 */
export const saveRecordingPlan = (
  db: DatabaseSync,
  input: TaskStart,
  scope: string,
  profile: string,
  cast: ProductionVoice[],
  parts: RecordingPart[],
  previous?: string
): string => {
  if (previous) settle(db, previous, 'cancelled');
  const id = enqueue(db, input);
  if (!id || !input.recording) throw new Error('录制已提交');
  const now = Date.now();
  db.prepare('INSERT INTO plans VALUES(?,?,?,?,?,?,?)').run(
    id,
    input.recording.token,
    scope,
    profile,
    JSON.stringify(cast),
    now,
    input.recording.acceptRisk ? now : null
  );
  const step = db.prepare(`INSERT INTO task_steps(task_id,step_no,phase,lane,state) VALUES(?,?,'segment',?,?)`);
  const segment = db.prepare('INSERT INTO segments VALUES(?,?,?,?,?,?,?,?,?)');
  const names = new Map(cast.map((role) => [role.id, role.name]));
  for (const [index, part] of parts.entries()) {
    const { key, action, start, end, text, references, slots, assetId, attemptId } = part;
    const roles = Object.keys(slots).map((key) => names.get(key));
    step.run(id, index + 2, action === 'download' ? 'download' : 'record', assetId ? 'done' : 'waiting');
    segment.run(
      id,
      index + 2,
      start + 1,
      end,
      key,
      JSON.stringify({ text, references, slots, roles }),
      action,
      attemptId ?? null,
      assetId ?? null
    );
  }
  checkpoint(db, id);
  return id;
};

/**
 * 每个派发边界取当前版本核对。全剧换声撤销首次确认，角色改名也会使尚未发出的请求失效。
 */
export const recordingScope = (db: DatabaseSync, task: StudioTask): string => {
  const row = db
    .prepare(
      `SELECT p.scope_key,p.cast_json,t.input_json,e.preparation_json,d.narrator_version_id
    FROM plans p JOIN tasks t ON t.id=p.task_id JOIN episodes e ON e.id=t.episode_id
    JOIN dramas d ON d.id=t.drama_id AND d.archived_at IS NULL
    WHERE t.id=? AND t.run_no=? AND t.status='running' AND e.source_rev=t.input_version`
    )
    .get(task.id, task.run);
  if (!row?.preparation_json) throw new Error('SOURCE_CHANGED');
  const current = JSON.parse(String(row.preparation_json));
  const input = JSON.parse(String(row.input_json));
  if ((current.scriptRev ?? 0) !== input.scriptRev || (current.reviewRev ?? 0) !== input.reviewRev)
    throw new Error('SOURCE_CHANGED');
  if (!current.voices) throw new Error('VOICE_CHANGED');
  const scope = String(row.scope_key);
  const cast = JSON.parse(String(row.cast_json)) as ProductionVoice[];
  const bindings = new Map<string, string>(JSON.parse(current.voices));
  const renamed = db.prepare(
    'SELECT name,voice_version_id FROM characters WHERE id=? AND drama_id=? AND archived_at IS NULL'
  );
  for (const role of cast) {
    if (bindings.get(role.id) !== role.version) throw new Error('VOICE_CHANGED');
    if (role.id === '@narrator') {
      if (row.narrator_version_id !== role.version) throw new Error('VOICE_CHANGED');
      continue;
    }
    const actual = renamed.get(role.id, task.dramaId);
    if (actual?.name !== role.name || actual.voice_version_id !== role.version) throw new Error('VOICE_CHANGED');
  }
  try {
    verifyCast(db, current.voices, scope);
  } catch {
    throw new Error('VOICE_CHANGED');
  }
  return scope;
};

/**
 * 独立于库内任务保存本次确认的新录范围，派发前核对实际文字和声音引用顺序。
 */
export const dispatchDigest = (scope: string, part: Pick<RecordingPart, 'key' | 'text' | 'references'>): string =>
  createHash('sha256')
    .update(JSON.stringify([scope, part.key, part.text, part.references]))
    .digest('hex');

/**
 * 领取下一段，写入派发意图后才能发出计费请求。历史许可不能跨进程或跨暂停复用。
 */
export const takeRecording = (
  db: DatabaseSync,
  task: StudioTask,
  allowed?: ReadonlyMap<number, string>
): RecordingWork => {
  const scope = recordingScope(db, task);
  const row = db
    .prepare(
      `SELECT s.*,a.receipt_ref,a.state,p.risk_accepted_at FROM segments s JOIN plans p ON p.task_id=s.task_id
    LEFT JOIN attempts a ON a.id=s.attempt_id WHERE s.task_id=? AND s.asset_id IS NULL ORDER BY s.step_no LIMIT 1`
    )
    .get(task.id);
  if (!row) {
    const assets = db.prepare('SELECT asset_id FROM segments WHERE task_id=? ORDER BY step_no').all(task.id);
    if (!assets.length || assets.length !== task.recording?.total) throw new Error('RECORDING_MEDIA');
    return { action: 'merge' as const, assets: assets.map((item) => String(item.asset_id)) };
  }
  const step = Number(row.step_no);
  db.prepare("UPDATE task_steps SET state='running' WHERE task_id=? AND step_no=?").run(task.id, step);
  if (row.attempt_id) {
    if (!row.receipt_ref || !['received', 'succeeded'].includes(String(row.state))) throw new Error('RECEIPT_UNKNOWN');
    return {
      action: 'download' as const,
      scope,
      step,
      attempt: String(row.attempt_id),
      receipt: String(row.receipt_ref),
    };
  }
  if (row.action !== 'record' || !allowed) throw new Error('RECORDING_INTERRUPTED');
  const { text, references } = JSON.parse(String(row.request_json)) as RecordingPart;
  if (allowed.get(step) !== dispatchDigest(scope, { key: String(row.input_key), text, references }))
    throw new Error('SOURCE_CHANGED');
  const attempt = randomUUID();
  const now = Date.now();
  if (row.risk_accepted_at)
    db.prepare(
      `UPDATE attempts SET retry_confirmed_at=? WHERE charge_key=? AND state='unknown' AND retry_confirmed_at IS NULL`
    ).run(row.risk_accepted_at, row.input_key);
  db.prepare(
    `INSERT INTO attempts(id,task_id,step_no,attempt_no,charge_key,state,created_at,updated_at)
    VALUES(?,?,?,1,?,'sending',?,?)`
  ).run(attempt, task.id, step, row.input_key, now, now);
  db.prepare('UPDATE segments SET attempt_id=? WHERE task_id=? AND step_no=?').run(attempt, task.id, step);
  checkpoint(db, task.id);
  return { action: 'generate' as const, scope, step, attempt, text, references };
};

/**
 * 回执归原请求，即使暂停、取消、换声也只记证据，不因停止动作丢弃已取得的音频地址。
 */
export const storeReceipt = (
  db: DatabaseSync,
  id: string,
  attempt: string,
  result: Exclude<RecordingResult, { audio: Uint8Array }>
): void => {
  if (!result.receipt || !result.requestId || !Number.isSafeInteger(result.durationMs) || result.durationMs <= 0)
    throw new Error('RECEIPT_UNKNOWN');
  const now = Date.now();
  const written = db
    .prepare(
      `UPDATE attempts SET state='received',receipt_ref=?,request_id=?,usage_ms=?,received_at=?,updated_at=?
    WHERE id=? AND task_id=? AND state='sending'`
    )
    .run(result.receipt, result.requestId, result.durationMs, now, now, attempt, id);
  if (written.changes) {
    db.prepare(
      "UPDATE task_steps SET lane='download',state='waiting' WHERE task_id=? AND step_no=(SELECT step_no FROM attempts WHERE id=?) AND state='running'"
    ).run(id, attempt);
    checkpoint(db, id);
  }
};

/**
 * 只更新原尝试的发送结论。下载失败仍保留回执；不能证明未发出时禁止隐式重发。
 */
export const recordFailure = (
  db: DatabaseSync,
  attempt: string,
  reason: string,
  taskId: string,
  diagnostic?: RecordingDiagnostic
): void => {
  const status = reason === 'RECEIPT_UNKNOWN' ? 'unknown' : 'failed';
  db.prepare(
    `UPDATE attempts SET state=CASE WHEN state='sending' THEN ? ELSE state END,
    error_code=?,updated_at=? WHERE id=?`
  ).run(status, reason, Date.now(), attempt);
  // 下载可复用旧任务的尝试，诊断只挂到当前任务，不能覆盖原请求号和计费凭证。
  if (diagnostic)
    db.prepare(
      "UPDATE task_steps SET checkpoint_json=json_set(checkpoint_json,'$.recording.diagnostic',json(?)) WHERE task_id=? AND step_no=1"
    ).run(JSON.stringify(diagnostic), taskId);
};

/**
 * 已校验的录音登记到实际采用的段，同时使原请求可供后续方案复用。
 */
export const attachRecording = (db: DatabaseSync, id: string, attempt: string, step: number, asset: string): void => {
  db.prepare("UPDATE attempts SET state='succeeded',asset_id=?,error_code=NULL,updated_at=? WHERE id=?").run(
    asset,
    Date.now(),
    attempt
  );

  // 重新下载可能由另一份方案完成。时间戳随原请求复用，不改变原任务的执行状态。
  db.prepare(
    `UPDATE task_steps SET checkpoint_json=(SELECT checkpoint_json FROM task_steps WHERE task_id=? AND step_no=?)
    WHERE (task_id,step_no)=(SELECT task_id,step_no FROM attempts WHERE id=?)`
  ).run(id, step, attempt);
  db.prepare("UPDATE task_steps SET state='done' WHERE task_id=? AND step_no=?").run(id, step);
  db.prepare('UPDATE segments SET asset_id=? WHERE task_id=? AND step_no=? AND attempt_id=?').run(
    asset,
    id,
    step,
    attempt
  );
  checkpoint(db, id);
};

/**
 * 文件写盘前登记摘要。若进程在重命名后、登记业务引用前中断，重开可直接校验文件。
 */
export const expectRecording = (db: DatabaseSync, id: string, step: number, audio: Uint8Array, srt?: string): void => {
  const expected = {
    timing: segmentTiming(db, id, step, audio, srt),
    hash: createHash('sha256').update(audio).digest('hex'),
    size: audio.byteLength,
  };
  db.prepare("UPDATE task_steps SET checkpoint_json=? WHERE task_id=? AND step_no=? AND state='running'").run(
    JSON.stringify(expected),
    id,
    step
  );
};

/**
 * 仅检查有完整下载证据的未登记片段。找不到文件时仍保留回执，交给正常下载流程。
 */
export const recoverDownloads = (db: DatabaseSync, root: string): void => {
  const rows = db
    .prepare(
      `SELECT t.task_id,t.step_no,t.checkpoint_json,s.attempt_id FROM task_steps t
    JOIN segments s USING(task_id,step_no) WHERE t.phase='segment' AND t.checkpoint_json IS NOT NULL
    AND s.asset_id IS NULL AND s.attempt_id IS NOT NULL AND t.state='running'`
    )
    .all();
  for (const row of rows) {
    const { hash, size } = JSON.parse(String(row.checkpoint_json));
    let file;
    try {
      file = recoverRecording(root, hash, size);
    } catch {
      continue;
    }
    if (file)
      transaction(db, () =>
        attachRecording(db, String(row.task_id), String(row.attempt_id), Number(row.step_no), file.publish(db))
      );
  }
};

/**
 * 派发新录前重新检查本次依赖的已有文件，磁盘掉线或旧片段被替换时停止扩大费用。
 */
export const verifyRecordedParts = (db: DatabaseSync, root: string, id: string): void => {
  const parts = db.prepare('SELECT asset_id FROM segments WHERE task_id=? AND asset_id IS NOT NULL').iterate(id);
  for (const part of parts) {
    if (!validRecording(db, root, String(part.asset_id))) throw new Error('RECORDING_MEDIA');
  }
};

/**
 * 顺序合成成功后再一次发布成片及每个来源，旧成片从不覆写。
 */
export const publishMaster = (
  db: DatabaseSync,
  task: StudioTask,
  asset: string,
  durationMs: number,
  root: string
): void => {
  recordingScope(db, task);
  const master = { id: randomUUID(), durationMs, ...masterTiming(db, root, task.id, durationMs) };
  db.prepare('INSERT INTO masters VALUES(?,?,?,?,?)').run(master.id, task.id, asset, durationMs, Date.now());
  db.prepare('INSERT INTO master_parts SELECT ?,task_id,step_no,asset_id FROM segments WHERE task_id=?').run(
    master.id,
    task.id
  );
  db.prepare("UPDATE episodes SET preparation_json=json_set(preparation_json,'$.masterId',?) WHERE id=?").run(
    master.id,
    task.episodeId
  );
  checkpoint(db, task.id, master);
  settle(db, task.id, 'done');
};

/**
 * 只读当前剧集版本的已发布成片，损坏时恢复为待制作，允许从完好的分段重新合成。
 */
export const findMaster = (
  db: DatabaseSync,
  root: string,
  id: string,
  episodeId?: string
): (ProductionMaster & { path: string; size: number }) | undefined => {
  const row = db
    .prepare(
      `SELECT m.asset_id,m.duration_ms,a.byte_size,t.episode_id FROM masters m JOIN assets a ON a.id=m.asset_id
    JOIN tasks t ON t.id=m.task_id AND t.status='done' JOIN episodes e ON e.id=t.episode_id AND e.source_rev=t.input_version
    JOIN dramas d ON d.id=e.drama_id AND d.archived_at IS NULL WHERE m.id=? AND json_extract(e.preparation_json,'$.masterId')=m.id`
    )
    .get(id);
  if (!row || (episodeId && row.episode_id !== episodeId) || !validRecording(db, root, String(row.asset_id))) return;
  return {
    id,
    durationMs: Number(row.duration_ms),
    path: join(root, 'assets', String(row.asset_id)),
    size: Number(row.byte_size),
  };
};
