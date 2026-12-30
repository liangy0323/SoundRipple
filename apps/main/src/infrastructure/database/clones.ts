import type { DatabaseSync } from 'node:sqlite';
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { CloneRecord, CloneStorageCommand, StoredClone } from '@/types';
import { readAsset, stageAsset } from './assets';
import { usableVersions } from './casting';
import { transaction } from './connection';

const references = (db: DatabaseSync, id: string): string[] =>
  db
    .prepare(
      `
 SELECT d.title || ' · 旁白' AS label FROM dramas d JOIN voice_versions v ON v.id=d.narrator_version_id
 WHERE v.voice_id=? AND d.archived_at IS NULL
 UNION ALL SELECT d.title || ' · ' || c.name FROM characters c JOIN dramas d ON d.id=c.drama_id
 JOIN voice_versions v ON v.id=c.voice_version_id
 WHERE v.voice_id=? AND c.archived_at IS NULL AND d.archived_at IS NULL`
    )
    .all(id, id)
    .map((r) => String(r.label));

/** 同一摘要可能仍被其他录音、原稿或作品引用。外键阻止误删共享资源。 */
const release = (db: DatabaseSync, key: unknown): boolean => {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) return false;
  try {
    return !!db.prepare('DELETE FROM assets WHERE id=? AND path_key=?').run(key, key).changes;
  } catch (error) {
    if ((error as { errcode?: number }).errcode === 787) return false;
    throw error;
  }
};

/** 文件系统不参与 SQLite 回滚。先提交待清理清单，再逐个删除，重试时重新核对共享引用。 */
const cleanup = (db: DatabaseSync, root: string, id: string, keys: string[]): void => {
  for (const key of keys) {
    if (!/^[a-f0-9]{64}$/.test(key) || db.prepare('SELECT 1 FROM assets WHERE path_key=?').get(key)) continue;
    try {
      unlinkSync(join(root, 'assets', key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  if (keys.length) db.prepare("UPDATE voice_clones SET cleanup='[]' WHERE id=?").run(id);
};

const bind = (db: DatabaseSync, record: CloneRecord): void => {
  const { id, scope, profile, fileId, consentAt } = record;
  const now = Date.now();
  if (!fileId) throw new Error('缺少音色文件');
  db.prepare(
    `INSERT INTO voices(id,origin,name,age_label,gender_label,description,created_at)
 VALUES(?,'clone',?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,age_label=excluded.age_label,
 gender_label=excluded.gender_label,description=excluded.description`
  ).run(id, profile.name, profile.age, profile.gender, profile.style, now);
  const result = db
    .prepare(
      `INSERT INTO voice_versions(id,voice_id,origin,revision,provider,scope_key,model,file_id,register_key,
 source_id,sample_id,owned,state,consent_at,consent_scope,accepted_at,created_at)
 SELECT id,id,'clone',1,'ark',?,'doubao-seed-audio-1-5-261128',?,id,source_id,sample_id,1,'ready',?,
 'voiceover-long-term-v1',?,? FROM voice_clones WHERE id=? AND sample_id IS NOT NULL
 ON CONFLICT(id) DO UPDATE SET scope_key=excluded.scope_key WHERE revoked_at IS NULL`
    )
    .run(scope, fileId, consentAt, now, now, id);
  if (!result.changes) throw new Error('未验收的音色不能使用');
};

/** 先在受管目录写入完整文件，再在同一事务中关联资料和验收结果。 */
export const cloneStorage = (db: DatabaseSync, root: string, command: CloneStorageCommand): unknown => {
  if (command.op === 'list') {
    return db
      .prepare(
        `SELECT c.id,c.journal,EXISTS (
          SELECT 1 FROM (${usableVersions}) v WHERE v.origin='clone' AND v.voice_id=c.id
        ) AS usable FROM voice_clones c ORDER BY c.rowid DESC`
      )
      .all({ now: Date.now() })
      .map(
        (row): StoredClone => ({
          record: JSON.parse(String(row.journal)),
          usable: Boolean(row.usable),
          references: references(db, String(row.id)),
        })
      );
  }
  const id = command.op === 'write' ? command.record.id : command.id;
  const old = db.prepare('SELECT * FROM voice_clones WHERE id=?').get(id);
  if (command.op === 'read') {
    if (!old) throw new Error('未找到录音');
    return readAsset(db, root, String(command.kind === 'source' ? old.source_id : old.sample_id));
  }
  const pending: string[] = JSON.parse(String(old?.cleanup ?? '[]'));
  const retire = (...keys: unknown[]): void => {
    for (const key of keys) if (release(db, key)) pending.push(String(key));
    db.prepare('UPDATE voice_clones SET cleanup=? WHERE id=?').run(JSON.stringify(pending), id);
  };
  if (command.op === 'delete') {
    if (!old || references(db, id).length) throw new Error('仍有作品使用此音色');
    transaction(db, () => {
      db.prepare(
        "UPDATE voice_versions SET source_id=NULL,sample_id=NULL,state='removed',revoked_at=? WHERE voice_id=?"
      ).run(Date.now(), id);
      db.prepare('UPDATE voices SET archived_at=? WHERE id=?').run(Date.now(), id);
      db.prepare('UPDATE voice_clones SET source_id=NULL,sample_id=NULL WHERE id=?').run(id);
      retire(old.source_id, old.sample_id);
    });
    cleanup(db, root, id, pending);
    db.prepare('DELETE FROM voice_clones WHERE id=?').run(id);
    return true;
  }
  const { record } = command;
  const source = command.source && stageAsset(root, command.source);
  const sample = command.sample && stageAsset(root, command.sample);
  transaction(db, () => {
    if (!!source === !!old) throw new Error('音色记录已变化');
    if (record.stage === 'deleting' && references(db, id).length) throw new Error('音色仍被引用');
    const sampleId = sample?.(db) ?? old?.sample_id ?? null;
    db.prepare(
      `INSERT INTO voice_clones(id,source_id,sample_id,journal) VALUES(?,?,?,?)
   ON CONFLICT(id) DO UPDATE SET sample_id=excluded.sample_id,journal=excluded.journal`
    ).run(id, source?.(db) ?? String(old?.source_id), sampleId, JSON.stringify(record));
    if (record.stage === 'saved') bind(db, record);
    if (record.stage === 'deleting')
      db.prepare("UPDATE voice_versions SET state='removed',revoked_at=? WHERE voice_id=?").run(Date.now(), id);
    if (sample && old?.sample_id !== sampleId) retire(old?.sample_id);
  });
  cleanup(db, root, id, pending);
  return true;
};
