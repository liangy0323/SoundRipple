import type { DatabaseSync } from 'node:sqlite';
import { alignSegment, formatLrc, waveDuration, recordingLength } from '@/infrastructure/audio';
import type { LineTiming } from '@/types';
import { scriptLines } from './scripts';

/** 仅使用本次录制锁定的版本和最终选定的配音文本。 */
const spokenLines = (db: DatabaseSync, taskId: string): string[] => {
  const row = db
    .prepare(
      `SELECT e.id,e.preparation_json,s.body FROM tasks t
    JOIN episodes e ON e.id=t.episode_id AND e.source_rev=t.input_version
    JOIN episode_sources s ON s.episode_id=e.id AND s.rev=e.source_rev WHERE t.id=?`
    )
    .get(taskId);
  if (!row?.preparation_json) throw new Error('SOURCE_CHANGED');
  const body = String(row.body);
  return scriptLines(db, String(row.id), JSON.parse(String(row.preparation_json))).map(
    (line) => line.spokenText ?? body.slice(line.start, line.end)
  );
};

/** 下载检查点与音频摘要一起持久化。不给任务或日志附加字幕正文和签名地址。 */
export const segmentTiming = (
  db: DatabaseSync,
  id: string,
  step: number,
  audio: Uint8Array,
  srt?: string
): { duration: number } & Partial<LineTiming> => {
  const duration = waveDuration(audio);
  if (!srt) return { duration };
  const row = db.prepare('SELECT first_line,last_line FROM segments WHERE task_id=? AND step_no=?').get(id, step);
  if (!row) return { duration };
  const lines = spokenLines(db, id).slice(Number(row.first_line) - 1, Number(row.last_line));
  return { duration, ...alignSegment(lines, duration, srt) };
};

/** 使用逐段 PCM 时长累加绝对时间，最后才取整。旧版本没有字幕时不触发网络请求。 */
export const masterTiming = (
  db: DatabaseSync,
  root: string,
  taskId: string,
  durationMs: number,
  lines = spokenLines(db, taskId)
): LineTiming => {
  const parts = db
    .prepare(
      `SELECT s.first_line,s.last_line,s.asset_id,b.byte_size,
    json_extract(c.checkpoint_json,'$.timing') AS timing
    FROM segments s JOIN assets b ON b.id=s.asset_id
    JOIN attempts a ON a.id=s.attempt_id
    JOIN task_steps c ON c.task_id=a.task_id AND c.step_no=a.step_no
    WHERE s.task_id=? ORDER BY s.step_no`
    )
    .all(taskId);
  const startsMs: number[] = [];
  let elapsed = 0;
  let estimated = false;
  for (const part of parts) {
    const texts = lines.slice(Number(part.first_line) - 1, Number(part.last_line));
    const saved = JSON.parse(String(part.timing ?? 'null'));
    const duration = Number(saved?.duration) || recordingLength(root, String(part.asset_id), Number(part.byte_size));
    const timing = saved?.startsMs?.length === texts.length ? saved : alignSegment(texts, duration);
    if (timing.estimated) estimated = true;
    for (const start of timing.startsMs) startsMs.push(elapsed + start);
    elapsed += duration;
  }
  if (startsMs.length !== lines.length || !elapsed) return alignSegment(lines, durationMs);
  return {
    estimated,
    startsMs: startsMs.map((ms) => Math.min(durationMs - 1, Math.round((ms * durationMs) / elapsed))),
  };
};

/** 旧成片缺少时间轴时，回听与字幕导出使用相同的分段回退。 */
export const readTiming = (
  db: DatabaseSync,
  root: string,
  id: string,
  durationMs: number,
  lines?: string[]
): LineTiming => {
  const part = db
    .prepare(
      `SELECT m.task_id,json_extract(t.checkpoint_json,'$.recording.master') AS master
    FROM masters m JOIN task_steps t ON t.task_id=m.task_id AND t.step_no=1 WHERE m.id=?`
    )
    .get(id)!;
  const master = JSON.parse(String(part.master ?? 'null'));
  if (master?.id === id && Array.isArray(master.startsMs))
    return { startsMs: master.startsMs as number[], estimated: Boolean(master.estimated) };
  return masterTiming(db, root, String(part.task_id), durationMs, lines);
};

export const masterLyrics = (db: DatabaseSync, root: string, id: string, durationMs: number): string => {
  const task = db.prepare('SELECT task_id FROM masters WHERE id=?').get(id)!;
  const lines = spokenLines(db, String(task.task_id));
  return formatLrc(lines, readTiming(db, root, id, durationMs, lines).startsMs);
};
