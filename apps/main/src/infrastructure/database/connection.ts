import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { versionFour } from './version-four';
import { versionFive } from './version-five';
import { versionSix } from './version-six';
import { versionThree } from './version-three';
import { versionTwo } from './version-two';
import { schema } from './schema';

/**
 * 包含提交时的延迟外键检查，失败时一并回滚。
 */
export const transaction = <T>(db: DatabaseSync, write: () => T): T => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
};

/**
 * 升级前保留独立快照及全部受管文件。缺少文件或空间不足时保持原库版本。
 */
const backup = (db: DatabaseSync, directory: string, version: number): void => {
  const root = join(directory, 'backups', `v${version}-` + randomUUID());
  mkdirSync(join(root, 'assets'), { recursive: true });
  db.prepare('VACUUM INTO ?').run(join(root, 'soundripple.sqlite'));
  for (const row of db.prepare('SELECT path_key FROM assets').iterate()) {
    const key = String(row.path_key);
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('文件索引无效');
    copyFileSync(join(directory, 'assets', key), join(root, 'assets', key));
  }
};

/**
 * 检查预期表与索引，防止在完整设计草案库上执行迁移。
 */
const verify = (db: DatabaseSync, version: number): void => {
  const definition = migrations.slice(0, version).join('\n');
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  if (tables.length !== [0, 10, 13, 14, 16, 20, 22][version]) throw new Error('工作区版本不匹配');
  const objects = new Set(
    db
      .prepare('SELECT name FROM sqlite_schema')
      .all()
      .map((row) => row.name)
  );
  for (const [, name] of definition.matchAll(/CREATE (?:UNIQUE )?(?:TABLE|INDEX) (\w+)/g)) {
    if (!objects.has(name)) throw new Error('工作区结构不完整');
  }
  if (db.prepare('PRAGMA foreign_key_check').get() || db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
    throw new Error('工作区完整性检查失败');
};

const migrations = [schema, versionTwo, versionThree, versionFour, versionFive, versionSix];

/**
 * 先识别现有库，禁止重置未知库或用旧版程序接管新版库。
 */
export const openDatabase = (directory: string, existing = false): DatabaseSync => {
  if (!existing) mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, 'soundripple.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF');
    const pragma = (key: string) => db.prepare('PRAGMA ' + key).get()?.[key];
    if (pragma('foreign_keys') !== 1) throw new Error('外键未启用');
    const identity = pragma('application_id');
    const version = pragma('user_version');
    const empty = !identity && !version && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
    if (existing && empty) throw new Error('作品库为空');
    if (!empty) {
      if (identity !== 0x5352504c || !version || Number(version) > migrations.length || Number(version) < 1)
        throw new Error('无法识别工作区版本');
      verify(db, Number(version));
      if (version !== migrations.length) backup(db, directory, Number(version));
    }
    if (empty || version !== migrations.length)
      transaction(db, () => {
        for (const migration of migrations.slice(Number(version))) db.exec(migration);
        verify(db, migrations.length);
      });
    if (db.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode !== 'wal') throw new Error('工作区不支持 WAL');
    db.exec('PRAGMA synchronous=FULL');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
};
