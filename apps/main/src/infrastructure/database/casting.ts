import type { DatabaseSync } from 'node:sqlite';

/**
 * 按本地版本、授权与验收记录筛选可用音色。克隆列表和作品绑定共用同一条件。
 * 调用者传入当前毫秒时间 $now，并在使用克隆时核对当前凭据。此处不查询云端。
 */
export const usableVersions = `
  SELECT v.id,v.voice_id,v.revision,v.origin,v.scope_key
  FROM voice_versions v JOIN voices s ON s.id=v.voice_id
  LEFT JOIN voice_clones c ON c.id=v.register_key
  WHERE s.archived_at IS NULL AND v.revoked_at IS NULL AND (v.expires_at IS NULL OR v.expires_at>$now)
    AND v.provider='ark' AND v.model='doubao-seed-audio-1-5-261128' AND v.state='ready'
    AND (
      (v.origin='system' AND v.scope_key='public' AND v.voice_id='ark:'||v.speaker_id AND v.speaker_id<>'')
      OR (v.origin='clone' AND v.accepted_at IS NOT NULL AND v.consent_scope='voiceover-long-term-v1'
        AND v.scope_key<>'' AND v.file_id<>'' AND v.voice_id=c.id AND c.id=json_extract(c.journal,'$.id')
        AND v.source_id=c.source_id AND v.sample_id=c.sample_id
        AND json_extract(c.journal,'$.stage')='saved' AND json_extract(c.journal,'$.scope')=v.scope_key
        AND json_extract(c.journal,'$.fileId')=v.file_id AND json_extract(c.journal,'$.consentAt')=v.consent_at)
    )`;

const scopedVersions = `SELECT id,voice_id,revision FROM (${usableVersions}) WHERE origin='system' OR scope_key=$scope`;

/**
 * 首次确认只校验当前集实际出场的音色版本。空版本、已下架系统声、其他项目的克隆均不可用。
 */
export const verifyCast = (db: DatabaseSync, voices: string, scope = '', systemIds?: readonly string[]): void => {
  const directory = systemIds && new Set(systemIds);
  const rows = db
    .prepare(
      `SELECT v.voice_id FROM json_each($voices) b LEFT JOIN (${scopedVersions}) v
      ON v.id=json_extract(b.value,'$[1]')`
    )
    .all({ voices, scope, now: Date.now() });
  if (
    !rows.length ||
    rows.some(
      ({ voice_id: id }) => typeof id !== 'string' || (id.startsWith('ark:') && directory && !directory.has(id))
    )
  )
    throw new Error('请核对出场角色和旁白的音色');
};

/**
 * 修改角色资料时保留同一音色的原版本，失效则拒绝保存。开发样例只用于本地演示选角。
 */
export const selectVersion = (
  db: DatabaseSync,
  voiceId: string,
  previous: string | null,
  development: boolean,
  now: number,
  scope = ''
): string => {
  const row = db
    .prepare(
      `WITH candidates AS (
        ${scopedVersions}
        UNION ALL SELECT v.id,v.voice_id,v.revision FROM voice_versions v JOIN voices s ON s.id=v.voice_id
        WHERE $development AND v.state='preview' AND v.provider='local' AND v.scope_key='development'
          AND s.archived_at IS NULL AND v.revoked_at IS NULL AND (v.expires_at IS NULL OR v.expires_at>$now)
      )
      SELECT id FROM candidates WHERE voice_id=$voiceId
        AND (id=$previous OR NOT EXISTS (SELECT 1 FROM voice_versions WHERE id=$previous AND voice_id=$voiceId))
      ORDER BY revision DESC LIMIT 1`
    )
    .get({ voiceId, previous, scope, now, development: Number(development) });
  if (!row) throw new Error(voiceId.startsWith('clone:') ? '请核对克隆音色及其方舟项目' : '所选音色不可用');
  return String(row.id);
};

/**
 * 核对作品实际绑定的版本，忽略未选旁白和已归档资料。只返回失效的角色与音色标识，
 * 不向页面暴露凭据、文件编号或授权信息。系统音色还需在最新目录中核对。
 */
export const invalidBindings = (
  db: DatabaseSync,
  dramaId: string,
  scope = ''
): { speaker: string; voiceId: string }[] =>
  db
    .prepare(
      `WITH bindings(speaker,version) AS (
        SELECT '@narrator',narrator_version_id FROM dramas WHERE id=$dramaId AND archived_at IS NULL
        UNION ALL SELECT c.id,c.voice_version_id FROM characters c JOIN dramas d ON d.id=c.drama_id
        WHERE d.id=$dramaId AND d.archived_at IS NULL AND c.archived_at IS NULL
      )
      SELECT b.speaker,v.voice_id FROM bindings b JOIN voice_versions v ON v.id=b.version
      WHERE NOT EXISTS (SELECT 1 FROM (${scopedVersions}) valid WHERE valid.id=b.version)`
    )
    .all({ dramaId, scope, now: Date.now() })
    .map((row) => ({ speaker: String(row.speaker), voiceId: String(row.voice_id) }));
