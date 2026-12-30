/**
 * 版本二只开放单集原稿处理与本地制作演示。成果随剧集保存，清理历史不影响选角入口。
 */
export const versionTwo = `
ALTER TABLE episodes ADD COLUMN preparation_json TEXT CHECK (preparation_json IS NULL OR json_valid(preparation_json));

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('prepare','record')),
  drama_id TEXT NOT NULL,
  episode_id TEXT NOT NULL,
  input_version INTEGER NOT NULL,
  input_json TEXT NOT NULL CHECK (json_valid(input_json)),
  status TEXT NOT NULL CHECK (status IN ('queued','running','stopping','paused','blocked','failed','done','cancelled')),
  stop_action TEXT CHECK (stop_action IN ('pause','cancel')),
  reason TEXT,
  run_no INTEGER NOT NULL DEFAULT 0 CHECK (run_no >= 0),
  seq INTEGER NOT NULL DEFAULT 1 CHECK (seq > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  hidden_at INTEGER,
  FOREIGN KEY (drama_id, episode_id) REFERENCES episodes(drama_id, id),
  FOREIGN KEY (episode_id, input_version) REFERENCES episode_sources(episode_id, rev),
  CHECK ((status='stopping') = (stop_action IS NOT NULL)),
  CHECK (hidden_at IS NULL OR status IN ('done','cancelled'))
) STRICT;
CREATE UNIQUE INDEX task_episode_writer ON tasks(episode_id) WHERE status NOT IN ('done','cancelled');
CREATE INDEX task_list ON tasks(status, updated_at DESC) WHERE hidden_at IS NULL;

CREATE TABLE task_steps (
  task_id TEXT NOT NULL REFERENCES tasks(id),
  step_no INTEGER NOT NULL CHECK (step_no > 0),
  phase TEXT NOT NULL,
  lane TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('waiting','ready','running','blocked','done','cancelled')),
  ready_at INTEGER,
  checkpoint_json TEXT CHECK (checkpoint_json IS NULL OR json_valid(checkpoint_json)),
  PRIMARY KEY (task_id, step_no),
  CHECK (state <> 'ready' OR ready_at IS NOT NULL)
) STRICT;
CREATE INDEX ready_steps ON task_steps(lane, ready_at, task_id, step_no) WHERE state='ready';

-- 请求标识只作追溯。临时凭据只存受保护存储的引用。
CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  step_no INTEGER NOT NULL,
  attempt_no INTEGER NOT NULL CHECK (attempt_no > 0),
  charge_key TEXT,
  retry_confirmed_at INTEGER,
  state TEXT NOT NULL CHECK (state IN ('sending','unknown','received','succeeded','failed','cancelled')),
  request_id TEXT,
  receipt_ref TEXT,
  usage_ms INTEGER CHECK (usage_ms >= 0),
  asset_id TEXT REFERENCES assets(id),
  error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (task_id, step_no, attempt_no),
  FOREIGN KEY (task_id, step_no) REFERENCES task_steps(task_id, step_no),
  CHECK (state <> 'unknown' OR charge_key IS NOT NULL),
  CHECK (retry_confirmed_at IS NULL OR charge_key IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX attempt_in_flight ON attempts(charge_key)
  WHERE charge_key IS NOT NULL AND (state='sending' OR (state='unknown' AND retry_confirmed_at IS NULL));
PRAGMA user_version=2;
`;
