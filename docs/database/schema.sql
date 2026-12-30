-- SoundRipple 数据库设计草案。仅供空白内存库评审，不作为生产迁移脚本。
PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;
PRAGMA application_id = 0x5352504C; -- SRPL
PRAGMA user_version = 1;

-- 01 文件与全局音色
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  path_key TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  content_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE voices (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL CHECK (origin IN ('system','clone')),
  name TEXT NOT NULL CHECK (trim(name) <> ''),
  age_label TEXT,
  gender_label TEXT,
  description TEXT,
  avatar_id TEXT REFERENCES assets(id),
  created_at INTEGER NOT NULL,
  archived_at INTEGER,
  UNIQUE (id, origin)
) STRICT;

-- 新录音创建新版本。授权、处理状态和到期时间分别判断。
CREATE TABLE voice_versions (
  id TEXT PRIMARY KEY,
  voice_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  provider TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  model TEXT NOT NULL,
  speaker_id TEXT,
  file_id TEXT,
  register_key TEXT UNIQUE,
  source_id TEXT REFERENCES assets(id),
  sample_id TEXT REFERENCES assets(id),
  owned INTEGER NOT NULL DEFAULT 0 CHECK (owned IN (0,1)),
  state TEXT NOT NULL CHECK (state IN ('pending','ready','failed','removed')),
  consent_at INTEGER,
  consent_scope TEXT,
  revoked_at INTEGER,
  expires_at INTEGER,
  accepted_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (voice_id, origin) REFERENCES voices(id, origin),
  UNIQUE (voice_id, revision),
  CHECK ((origin='system' AND speaker_id IS NOT NULL AND file_id IS NULL)
      OR (origin='clone' AND speaker_id IS NULL AND consent_at IS NOT NULL AND consent_scope IS NOT NULL
          AND (state <> 'ready' OR file_id IS NOT NULL)))
) STRICT;
CREATE INDEX voice_by_file ON voice_versions(provider, scope_key, model, file_id) WHERE file_id IS NOT NULL;

-- 02 作品、整本目录和剧集
CREATE TABLE dramas (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (trim(title) <> ''),
  cover_preset TEXT CHECK (cover_preset IN ('door','letter','tide')),
  cover_id TEXT REFERENCES assets(id),
  narrator_version_id TEXT REFERENCES voice_versions(id),
  created_at INTEGER NOT NULL,
  edited_at INTEGER NOT NULL,
  archived_at INTEGER,
  CHECK ((cover_preset IS NULL) <> (cover_id IS NULL))
) STRICT;
CREATE INDEX recent_dramas ON dramas(edited_at DESC, id) WHERE archived_at IS NULL;

CREATE TABLE characters (
  id TEXT PRIMARY KEY,
  drama_id TEXT NOT NULL REFERENCES dramas(id),
  name TEXT NOT NULL CHECK (name=trim(name) AND name NOT IN ('','旁白')),
  role TEXT NOT NULL DEFAULT 'supporting' CHECK (role IN ('lead','supporting')),
  voice_version_id TEXT NOT NULL REFERENCES voice_versions(id),
  description TEXT,
  created_at INTEGER NOT NULL,
  archived_at INTEGER,
  UNIQUE (drama_id, id)
) STRICT;
-- 待确认建议：同一作品的未归档角色使用不同名称。
CREATE UNIQUE INDEX character_name ON characters(drama_id, name) WHERE archived_at IS NULL;
CREATE INDEX character_voice ON characters(voice_version_id);

CREATE TABLE manuscripts (
  drama_id TEXT PRIMARY KEY REFERENCES dramas(id),
  file_id TEXT NOT NULL REFERENCES assets(id),
  file_name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('txt','docx','md')),
  original_text TEXT NOT NULL,
  outline_rev INTEGER NOT NULL DEFAULT 1 CHECK (outline_rev > 0),
  imported_at INTEGER NOT NULL,
  confirmed_at INTEGER
) STRICT;

CREATE TABLE chapters (
  drama_id TEXT NOT NULL REFERENCES manuscripts(drama_id),
  start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
  title TEXT NOT NULL,
  PRIMARY KEY (drama_id, start_offset)
) STRICT;

-- 当前指针只允许引用同集同版本链。首份原稿在同一事务内写入。
CREATE TABLE episodes (
  id TEXT PRIMARY KEY,
  drama_id TEXT NOT NULL REFERENCES dramas(id),
  number INTEGER NOT NULL CHECK (number > 0),
  title TEXT NOT NULL DEFAULT '',
  chapter_start INTEGER,
  source_rev INTEGER NOT NULL DEFAULT 1 CHECK (source_rev > 0),
  script_rev INTEGER,
  plan_id TEXT,
  master_id TEXT,
  stage TEXT NOT NULL DEFAULT 'source' CHECK (stage IN ('source','cast','review','produce','done')),
  created_at INTEGER NOT NULL,
  last_edit_at INTEGER,
  UNIQUE (drama_id, id),
  UNIQUE (drama_id, number),
  UNIQUE (drama_id, chapter_start),
  FOREIGN KEY (drama_id, chapter_start) REFERENCES chapters(drama_id, start_offset),
  FOREIGN KEY (id, source_rev) REFERENCES episode_sources(episode_id, rev) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (id, source_rev, script_rev) REFERENCES scripts(episode_id, source_rev, rev),
  FOREIGN KEY (id, script_rev, plan_id) REFERENCES plans(episode_id, script_rev, id),
  FOREIGN KEY (id, plan_id, master_id) REFERENCES masters(episode_id, plan_id, id),
  CHECK ((script_rev IS NOT NULL) = (stage <> 'source')),
  CHECK ((plan_id IS NOT NULL) = (stage IN ('produce','done'))),
  CHECK ((master_id IS NOT NULL) = (stage = 'done'))
) STRICT;
CREATE INDEX recent_episodes ON episodes(drama_id, last_edit_at DESC, id) WHERE last_edit_at IS NOT NULL;

CREATE TABLE episode_sources (
  episode_id TEXT NOT NULL REFERENCES episodes(id),
  rev INTEGER NOT NULL CHECK (rev > 0),
  origin TEXT NOT NULL CHECK (origin IN ('chapter','paste','file','edit')),
  file_id TEXT REFERENCES assets(id),
  body TEXT NOT NULL CHECK (length(body) > 0),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (episode_id, rev),
  CHECK (origin <> 'file' OR file_id IS NOT NULL)
) STRICT;

-- 03 演绎稿、人工确认、制作方案
CREATE TABLE scripts (
  episode_id TEXT NOT NULL,
  rev INTEGER NOT NULL CHECK (rev > 0),
  source_rev INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (episode_id, rev),
  UNIQUE (episode_id, source_rev, rev),
  FOREIGN KEY (episode_id, source_rev) REFERENCES episode_sources(episode_id, rev)
) STRICT;

CREATE TABLE script_lines (
  drama_id TEXT NOT NULL,
  episode_id TEXT NOT NULL,
  script_rev INTEGER NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
  end_offset INTEGER NOT NULL CHECK (end_offset > start_offset),
  speaker TEXT NOT NULL CHECK (speaker IN ('unknown','narrator','character')),
  character_id TEXT,
  issue TEXT,
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0,1)),
  PRIMARY KEY (episode_id, script_rev, ordinal),
  UNIQUE (episode_id, script_rev, start_offset),
  FOREIGN KEY (drama_id, episode_id) REFERENCES episodes(drama_id, id),
  FOREIGN KEY (episode_id, script_rev) REFERENCES scripts(episode_id, rev),
  FOREIGN KEY (drama_id, character_id) REFERENCES characters(drama_id, id),
  CHECK ((speaker='character') = (character_id IS NOT NULL)),
  CHECK (speaker <> 'unknown' OR checked=0)
) STRICT;
CREATE INDEX lines_by_character ON script_lines(drama_id, character_id, episode_id, script_rev);

-- 第一确认冻结台词和声音。第二确认记录本次范围，历史时间戳不授予重启后派发权。
CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL,
  script_rev INTEGER NOT NULL,
  cast_json TEXT NOT NULL CHECK (json_valid(cast_json) AND json_type(cast_json)='array'),
  reviewed_at INTEGER NOT NULL,
  manifest_hash TEXT,
  approved_at INTEGER,
  UNIQUE (episode_id, id),
  UNIQUE (episode_id, script_rev, id),
  FOREIGN KEY (episode_id, script_rev) REFERENCES scripts(episode_id, rev),
  CHECK (approved_at IS NULL OR (approved_at >= reviewed_at AND manifest_hash IS NOT NULL))
) STRICT;

CREATE TABLE segments (
  plan_id TEXT NOT NULL REFERENCES plans(id),
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  first_line INTEGER NOT NULL CHECK (first_line > 0),
  last_line INTEGER NOT NULL CHECK (last_line >= first_line),
  input_hash TEXT NOT NULL,
  request_json TEXT NOT NULL CHECK (json_valid(request_json) AND json_type(request_json)='object'),
  PRIMARY KEY (plan_id, ordinal)
) STRICT;

CREATE TABLE masters (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  created_at INTEGER NOT NULL,
  UNIQUE (episode_id, id),
  UNIQUE (episode_id, plan_id, id),
  FOREIGN KEY (episode_id, plan_id) REFERENCES plans(episode_id, id)
) STRICT;

CREATE TABLE exports (
  id TEXT PRIMARY KEY,
  master_id TEXT NOT NULL REFERENCES masters(id),
  output_name TEXT NOT NULL,
  destination_ref TEXT NOT NULL,
  format TEXT NOT NULL,
  exported_at INTEGER NOT NULL
) STRICT;
CREATE INDEX exports_by_master ON exports(master_id, exported_at DESC);

-- 04 队列与恢复。作品级、单集级、音色级目标互斥。
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('import','prepare','record','export','register','audition')),
  drama_id TEXT REFERENCES dramas(id),
  episode_id TEXT,
  voice_version_id TEXT REFERENCES voice_versions(id),
  plan_id TEXT,
  master_id TEXT,
  input_version TEXT NOT NULL,
  input_json TEXT NOT NULL CHECK (json_valid(input_json) AND json_type(input_json)='object'),
  target_key TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued','running','stopping','paused','blocked','failed','done','cancelled')),
  stop_action TEXT CHECK (stop_action IN ('pause','cancel')),
  reason TEXT,
  run_no INTEGER NOT NULL DEFAULT 0 CHECK (run_no >= 0),
  seq INTEGER NOT NULL DEFAULT 0 CHECK (seq >= 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  hidden_at INTEGER,
  UNIQUE (id, plan_id),
  FOREIGN KEY (drama_id, episode_id) REFERENCES episodes(drama_id, id),
  FOREIGN KEY (episode_id, plan_id) REFERENCES plans(episode_id, id),
  FOREIGN KEY (episode_id, master_id) REFERENCES masters(episode_id, id),
  CHECK ((drama_id IS NOT NULL) = (kind IN ('import','prepare','record','export'))),
  CHECK ((episode_id IS NOT NULL) = (kind IN ('prepare','record','export'))),
  CHECK ((voice_version_id IS NOT NULL) = (kind IN ('register','audition'))),
  CHECK ((plan_id IS NOT NULL) = (kind='record')),
  CHECK ((master_id IS NOT NULL) = (kind='export')),
  CHECK ((target_key IS NOT NULL) = (kind='export')),
  CHECK ((status='stopping') = (stop_action IS NOT NULL)),
  CHECK (hidden_at IS NULL OR status IN ('done','cancelled'))
) STRICT;
CREATE UNIQUE INDEX task_episode_writer ON tasks(episode_id)
  WHERE kind IN ('prepare','record') AND status IN ('queued','running','stopping','paused');
CREATE UNIQUE INDEX task_import ON tasks(drama_id)
  WHERE kind='import' AND status IN ('queued','running','stopping','paused');
CREATE UNIQUE INDEX task_voice ON tasks(voice_version_id)
  WHERE kind IN ('register','audition') AND status IN ('queued','running','stopping','paused');
CREATE UNIQUE INDEX task_export_path ON tasks(target_key)
  WHERE kind='export' AND status IN ('queued','running','stopping','paused');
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
  plan_id TEXT,
  segment_no INTEGER,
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
  FOREIGN KEY (task_id, plan_id) REFERENCES tasks(id, plan_id),
  FOREIGN KEY (plan_id, segment_no) REFERENCES segments(plan_id, ordinal),
  CHECK ((plan_id IS NULL) = (segment_no IS NULL)),
  CHECK (segment_no IS NULL OR charge_key IS NOT NULL),
  CHECK (state <> 'unknown' OR charge_key IS NOT NULL),
  CHECK (retry_confirmed_at IS NULL OR charge_key IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX attempt_in_flight ON attempts(charge_key)
  WHERE charge_key IS NOT NULL AND (state='sending' OR (state='unknown' AND retry_confirmed_at IS NULL));

CREATE TABLE master_parts (
  master_id TEXT NOT NULL REFERENCES masters(id),
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  attempt_id TEXT NOT NULL REFERENCES attempts(id),
  start_ms INTEGER NOT NULL CHECK (start_ms >= 0),
  PRIMARY KEY (master_id, ordinal)
) STRICT;

-- 允许同集复用录音，但旧尝试的输入必须匹配本次方案对应的段。
CREATE TRIGGER check_master_part BEFORE INSERT ON master_parts
WHEN NOT EXISTS (
  SELECT 1 FROM masters m
  JOIN segments target ON target.plan_id=m.plan_id AND target.ordinal=NEW.ordinal
  JOIN attempts a ON a.id=NEW.attempt_id AND a.state='succeeded' AND a.asset_id IS NOT NULL
  JOIN plans p ON p.id=a.plan_id AND p.episode_id=m.episode_id
  JOIN segments src ON src.plan_id=p.id AND src.ordinal=a.segment_no
  WHERE m.id=NEW.master_id AND target.input_hash=src.input_hash
)
BEGIN
  SELECT RAISE(ABORT, 'invalid master part');
END;

CREATE TRIGGER freeze_master_part BEFORE UPDATE ON master_parts
BEGIN
  SELECT RAISE(ABORT, 'immutable master part');
END;

-- 创作日按本地日历保存，查看、被动通知和后台完成不计创作。
CREATE TABLE activity (
  drama_id TEXT NOT NULL REFERENCES dramas(id),
  local_day TEXT NOT NULL,
  edit_count INTEGER NOT NULL CHECK (edit_count > 0),
  PRIMARY KEY (drama_id, local_day)
) STRICT;
CREATE INDEX activity_calendar ON activity(local_day, drama_id);
COMMIT;
