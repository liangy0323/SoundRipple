import { createHash, randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { MasterExport } from '@/types';
import { transaction } from './connection';
import { masterLyrics } from './timeline';
import { findMaster } from './recordings';

/**
 * 保存窗口只为当前有效成片提供默认文件名。旧任务成功、示例完成都不能替代成片检查。
 */
export const exportTitle = (db: DatabaseSync, root: string, masterId: string): string => {
  if (!findMaster(db, root, masterId)) throw new Error('EXPORT_SOURCE');
  const row = db
    .prepare(
      `SELECT d.title AS drama,e.number,e.title FROM masters m JOIN tasks t ON t.id=m.task_id
    JOIN episodes e ON e.id=t.episode_id JOIN dramas d ON d.id=e.drama_id WHERE m.id=?`
    )
    .get(masterId);
  if (!row) throw new Error('EXPORT_SOURCE');
  return [row.drama, '第' + String(row.number).padStart(2, '0') + '集', row.title].filter(Boolean).join(' - ');
};

/**
 * 位置选定后再核对一次成片。冻结已核实的源和本次写入权限，不根据后续的剧本改动切换版本。
 */
export const enqueueExport = (
  db: DatabaseSync,
  root: string,
  masterId: string,
  target: string,
  withLrc = false
): MasterExport => {
  const file = findMaster(db, root, masterId);
  if (!file) throw new Error('EXPORT_SOURCE');
  const lrc = withLrc ? masterLyrics(db, root, masterId, file.durationMs) : undefined;
  const id = randomUUID();
  const key = createHash('sha256').update(target.normalize('NFC').toLowerCase()).digest('hex');
  transaction(db, () => {
    db.prepare("UPDATE export_jobs SET status='cancelled',seq=seq+1 WHERE master_id=? AND status='failed'").run(
      masterId
    );
    db.prepare("INSERT INTO export_jobs(id,master_id,filename,target_key,status) VALUES(?,?,?,?,'queued')").run(
      id,
      masterId,
      basename(target),
      key
    );
  });
  return { id, lrc, source: file.path, assetId: basename(file.path), bytes: file.size, target };
};

/**
 * 文件完整交付后才写成功历史。更新只涉及导出任务，避免把已改稿的剧集标成已完成。
 */
export const completeExport = (db: DatabaseSync, id: string, target: string): void => {
  transaction(db, () => {
    const updated = db
      .prepare("UPDATE export_jobs SET status='done',progress=100,seq=seq+1 WHERE id=? AND status='running'")
      .run(id);
    if (updated.changes) db.prepare("INSERT INTO exports VALUES(?,?,'wav',?)").run(id, target, Date.now());
  });
};

/**
 * 只有面板中仍可见的交付记录可以请求系统定位文件。
 */
export const deliveredPath = (db: DatabaseSync, id: string): string => {
  const row = db
    .prepare(
      `SELECT target_path FROM exports x JOIN export_jobs j ON j.id=x.job_id
    WHERE j.id=? AND j.status='done' AND j.hidden_at IS NULL AND x.format='wav'`
    )
    .get(id);
  if (!row) throw new Error('EXPORT_MISSING');
  return String(row.target_path);
};
