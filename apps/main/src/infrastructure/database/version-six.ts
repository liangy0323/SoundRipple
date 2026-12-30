/**
 * 导出只读取固定成片，与写入剧集的任务共享调度。保存窗口授权的路径在交付前仅留在内存中，
 * 重启不能凭库内记录向外部目录写文件。清理任务展示不影响已交付记录。
 */
export const versionSix = `
CREATE TABLE export_jobs (
  id TEXT PRIMARY KEY,
  master_id TEXT NOT NULL REFERENCES masters(id),
  filename TEXT NOT NULL,
  target_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','cancelled','failed','done')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  reason TEXT,
  seq INTEGER NOT NULL DEFAULT 1 CHECK (seq > 0),
  hidden_at INTEGER,
  CHECK (hidden_at IS NULL OR status IN ('done','cancelled')),
  CHECK ((status='done') = (progress=100))
) STRICT;
CREATE UNIQUE INDEX export_target ON export_jobs(target_key) WHERE status IN ('queued','running');
CREATE INDEX visible_exports ON export_jobs(master_id) WHERE hidden_at IS NULL;

CREATE TABLE exports (
  job_id TEXT PRIMARY KEY REFERENCES export_jobs(id),
  target_path TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format='wav'),
  delivered_at INTEGER NOT NULL
) STRICT;
PRAGMA user_version=6;
`;
