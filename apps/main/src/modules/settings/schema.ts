/**
 * 设置库不参与作品库迁移，密钥引用只在本机有效。
 */
export const settingsSchema = `
CREATE TABLE IF NOT EXISTS chat_models (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  provider TEXT NOT NULL,
  preset_key TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  model TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  secret_ref TEXT UNIQUE REFERENCES settings_secrets(id) DEFERRABLE INITIALLY DEFERRED,
  proxy_mode TEXT NOT NULL DEFAULT 'direct' CHECK(proxy_mode IN ('direct','global','independent')),
  proxy_address TEXT,
  CHECK(proxy_mode<>'independent' OR length(trim(coalesce(proxy_address,'')))>0)
) STRICT;
CREATE TABLE IF NOT EXISTS workspace_location (
  id INTEGER PRIMARY KEY CHECK(id=1),
  directory TEXT NOT NULL,
  identity TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS preferences (
  id INTEGER PRIMARY KEY CHECK(id=1),
  default_chat TEXT REFERENCES chat_models(id),
  global_proxy TEXT,
  work_root TEXT NOT NULL CHECK(length(trim(work_root))>0),
  export_format TEXT NOT NULL DEFAULT 'wav' CHECK(export_format IN ('wav','mp3_320','flac','stems')),
  loudness_target INTEGER DEFAULT -16 CHECK(loudness_target IN (-16,-14)),
  with_lrc INTEGER NOT NULL DEFAULT 1 CHECK(with_lrc IN (0,1)),
  skip_startup_check INTEGER NOT NULL DEFAULT 0 CHECK(skip_startup_check IN (0,1)),
  cache_cleared_at INTEGER
) STRICT;

CREATE TRIGGER IF NOT EXISTS first_default AFTER INSERT ON chat_models BEGIN
  UPDATE preferences SET default_chat=NEW.id WHERE default_chat IS NULL;
END;

CREATE TRIGGER IF NOT EXISTS replace_default BEFORE DELETE ON chat_models
WHEN OLD.id=(SELECT default_chat FROM preferences WHERE id=1) BEGIN
  UPDATE preferences SET default_chat=(
    SELECT id FROM chat_models WHERE id<>OLD.id
    ORDER BY CASE WHEN preset_key IS NULL THEN 0 WHEN provider='deepseek' THEN 1 ELSE 2 END,sort_order,id LIMIT 1
  ) WHERE id=1;
END;
CREATE TABLE IF NOT EXISTS settings_secrets (
  id TEXT PRIMARY KEY,
  ciphertext BLOB NOT NULL CHECK(length(ciphertext)>0)
) STRICT;

-- 与方舟合成凭据分开保存。只记录与 Seed-TTS 2.0 音色目录匹配的公开样例。
CREATE TABLE IF NOT EXISTS ark_speaker_samples (
  voice_id TEXT PRIMARY KEY,
  sample_url TEXT,
  avatar_url TEXT,
  profile TEXT
) STRICT;

-- 仅保存方舟音频生成凭据。不可与聊天服务、豆包复刻或试验台互相借用。
CREATE TABLE IF NOT EXISTS ark_speech_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  secret_ref TEXT NOT NULL UNIQUE REFERENCES settings_secrets(id) DEFERRABLE INITIALLY DEFERRED,
  proxy_mode TEXT NOT NULL CHECK(proxy_mode IN ('direct','global','independent')),
  proxy_address TEXT,
  CHECK((proxy_mode='independent')=(proxy_address IS NOT NULL))
) STRICT;

-- 缺行表示跟随模型默认。更换型号或删除配置时清理，绝不向新型号继承。
CREATE TABLE IF NOT EXISTS model_efforts (
  model_id TEXT PRIMARY KEY REFERENCES chat_models(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  effort TEXT NOT NULL CHECK(effort IN ('off','on','low','medium','high','xhigh','max'))
) STRICT;
`;
