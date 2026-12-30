/**
 * 版本一只包含创作资料。后续制作与任务表通过独立迁移接入。
 */
export const schema = `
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
  state TEXT NOT NULL CHECK (state IN ('preview','pending','ready','failed','removed')),
  consent_at INTEGER,
  consent_scope TEXT,
  revoked_at INTEGER,
  expires_at INTEGER,
  accepted_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (voice_id, origin) REFERENCES voices(id, origin),
  UNIQUE (voice_id, revision),
  CHECK ((state='preview' AND provider='local' AND speaker_id IS NULL AND file_id IS NULL)
      OR (origin='system' AND speaker_id IS NOT NULL AND file_id IS NULL)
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
-- 同一作品的未归档角色使用不同名称。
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
  created_at INTEGER NOT NULL,
  last_edit_at INTEGER,
  UNIQUE (drama_id, id),
  UNIQUE (drama_id, number),
  UNIQUE (drama_id, chapter_start),
  FOREIGN KEY (drama_id, chapter_start) REFERENCES chapters(drama_id, start_offset),
  FOREIGN KEY (id, source_rev) REFERENCES episode_sources(episode_id, rev) DEFERRABLE INITIALLY DEFERRED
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

CREATE TABLE activity (
  drama_id TEXT NOT NULL REFERENCES dramas(id),
  local_day TEXT NOT NULL,
  edit_count INTEGER NOT NULL CHECK (edit_count > 0),
  PRIMARY KEY (drama_id, local_day)
) STRICT;
CREATE INDEX activity_calendar ON activity(local_day, drama_id);
`;
