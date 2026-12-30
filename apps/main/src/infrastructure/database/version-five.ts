/**
 * 版本五将每次获准的范围、逐段来源、实际用量与已发布成片分开保存。
 * 原任务只保留摘要。取消或清理任务展示不会删除旧回执和已付费的录音。
 */
export const versionFive = `
ALTER TABLE attempts ADD COLUMN received_at INTEGER;

CREATE TABLE plans (
  task_id TEXT PRIMARY KEY REFERENCES tasks(id),
  digest TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  profile_json TEXT NOT NULL CHECK (json_valid(profile_json)),
  cast_json TEXT NOT NULL CHECK (json_valid(cast_json)),
  confirmed_at INTEGER NOT NULL,
  risk_accepted_at INTEGER
) STRICT;

-- 第一步保存整集进度，逐段尝试从第二步起。下载沿用原尝试，新录才有新的计费意图。
CREATE TABLE segments (
  task_id TEXT NOT NULL REFERENCES plans(task_id),
  step_no INTEGER NOT NULL CHECK (step_no > 1),
  first_line INTEGER NOT NULL CHECK (first_line > 0),
  last_line INTEGER NOT NULL CHECK (last_line >= first_line),
  input_key TEXT NOT NULL,
  request_json TEXT NOT NULL CHECK (json_valid(request_json)),
  action TEXT NOT NULL CHECK (action IN ('record','download','reuse')),
  attempt_id TEXT REFERENCES attempts(id),
  asset_id TEXT REFERENCES assets(id),
  PRIMARY KEY (task_id,step_no),
  FOREIGN KEY (task_id,step_no) REFERENCES task_steps(task_id,step_no)
) STRICT;
CREATE INDEX segment_inputs ON segments(input_key);
CREATE INDEX pending_segments ON segments(task_id,step_no) WHERE asset_id IS NULL;
CREATE INDEX recording_history ON attempts(charge_key,created_at DESC) WHERE charge_key IS NOT NULL;

CREATE TABLE masters (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL UNIQUE REFERENCES plans(task_id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  created_at INTEGER NOT NULL,
  UNIQUE (id,task_id)
) STRICT;

CREATE TABLE master_parts (
  master_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  step_no INTEGER NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  PRIMARY KEY(master_id,step_no),
  FOREIGN KEY (master_id,task_id) REFERENCES masters(id,task_id),
  FOREIGN KEY (task_id,step_no) REFERENCES segments(task_id,step_no)
) STRICT;
PRAGMA user_version=5;
`;
