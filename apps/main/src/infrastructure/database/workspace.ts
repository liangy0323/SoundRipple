import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ArkVoice, WorkspaceCommand, WorkspaceReceipt, WorkspaceVoice } from '@soundripple/shared';
import { cancelArchivedTasks } from './tasks';
import { stageAsset } from './assets';
import { transaction } from './connection';
import { appendEpisodes, importBook, saveOutline } from './manuscript';

/**
 * 仅供开发版选角，样例没有云端身份、授权或可派发的制作权限。
 */
export const seedSamples = (db: DatabaseSync, samples: WorkspaceVoice[]): void => {
  if (!Array.isArray(samples)) throw new Error('示例音色格式错误');
  transaction(db, () => {
    const voice = db.prepare(
      'INSERT INTO voices(id,origin,name,age_label,gender_label,description,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING'
    );
    const version =
      db.prepare(`INSERT INTO voice_versions(id,voice_id,origin,revision,provider,scope_key,model,state,created_at)
      VALUES(?,?,?,1,'local','development','','preview',?)`);
    for (const item of samples) {
      if (/^(ark|clone):/.test(item.id)) throw new Error('示例不能占用官方音色标识');
      const now = Date.now();
      if (voice.run(item.id, item.source, item.name, item.age, item.gender, item.style, now).changes)
        version.run(randomUUID(), item.id, item.source, now);
    }
  });
};

/**
 * 系统音色仅在首次选角时落入作品库。名称或标签更新不创建新版本。
 */
const bindSpeaker = (db: DatabaseSync, speaker: ArkVoice, now: number): void => {
  db.prepare(
    `INSERT INTO voices(id,origin,name,age_label,gender_label,description,created_at)
    VALUES(?,'system',?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,age_label=excluded.age_label,
      gender_label=excluded.gender_label,description=excluded.description WHERE voices.origin='system'`
  ).run(speaker.id, speaker.name, speaker.age, speaker.gender, speaker.style, now);
  db.prepare(
    `INSERT INTO voice_versions(id,voice_id,origin,revision,provider,scope_key,model,speaker_id,state,created_at)
    VALUES(?,?,'system',1,'ark','public','doubao-seed-audio-1-5-261128',?,'ready',?)
    ON CONFLICT(voice_id,revision) DO NOTHING`
  ).run(randomUUID(), speaker.id, speaker.id.slice(4), now);
};

/**
 * 原音色未变时保留原版本，不因修改简介切换到后续版本。
 */
const selectVersion = (
  db: DatabaseSync,
  voiceId: string,
  previous: string | null,
  development: boolean,
  now: number
): string => {
  const row = db
    .prepare(
      `SELECT v.id FROM voice_versions v JOIN voices s ON s.id=v.voice_id
    WHERE s.id=? AND s.archived_at IS NULL AND v.revoked_at IS NULL AND (v.expires_at IS NULL OR v.expires_at>?)
    AND ((v.state='ready' AND (v.origin='system' OR v.accepted_at IS NOT NULL)) OR (? AND v.state='preview'))
    ORDER BY (v.id=?) DESC, v.revision DESC LIMIT 1`
    )
    .get(voiceId, now, Number(development), previous);
  if (
    !row ||
    (previous &&
      row.id !== previous &&
      db.prepare('SELECT 1 FROM voice_versions WHERE id=? AND voice_id=?').get(previous, voiceId))
  )
    throw new Error('所选音色不可用');
  return String(row.id);
};

/**
 * 修改过的原稿追加新版本，最近编辑只指向手动处理过的单集。
 */
const editEpisode = (
  db: DatabaseSync,
  command: Extract<WorkspaceCommand, { kind: 'source' | 'touch' }>,
  now: number
): boolean => {
  const { id, episodeId } = command;
  const current = db
    .prepare(
      `SELECT s.rev,s.body FROM episodes e JOIN episode_sources s ON s.episode_id=e.id AND s.rev=e.source_rev
    WHERE e.drama_id=? AND e.id=?`
    )
    .get(id, episodeId);
  if (!current) throw new Error('剧集不存在');
  let rev = Number(current.rev);
  if (command.kind === 'source') {
    if (db.prepare("SELECT 1 FROM tasks WHERE episode_id=? AND status NOT IN ('done','cancelled')").get(episodeId))
      throw new Error('请先结束当前任务');
    if (command.script === current.body) return false;
    if (typeof command.script !== 'string' || !command.script.trim()) throw new Error('原稿不能为空');
    db.prepare("INSERT INTO episode_sources(episode_id,rev,origin,body,created_at) VALUES(?,?,'edit',?,?)").run(
      episodeId,
      ++rev,
      command.script,
      now
    );
  }
  if (command.kind === 'source') db.prepare('UPDATE episodes SET preparation_json=NULL WHERE id=?').run(episodeId);
  db.prepare('UPDATE episodes SET source_rev=?,last_edit_at=? WHERE id=?').run(rev, now, episodeId);
  return true;
};

/**
 * 文件准备和摘要计算在事务外完成，所有业务关联与创作记录一次提交。
 */
export const saveWorkspace = (
  db: DatabaseSync,
  root: string,
  command: WorkspaceCommand,
  development = false,
  speaker?: ArkVoice,
  scope?: string
): WorkspaceReceipt => {
  const work = command.kind === 'work' ? command : undefined;
  if (work?.book && work.episode) throw new Error('只能选择一种导入方式');
  const cover = work && typeof work.cover !== 'string' ? stageAsset(root, work.cover) : undefined;
  const file = work?.book?.file ?? work?.episode?.file;
  const original = file && stageAsset(root, file);
  return transaction(db, () => {
    const now = Date.now();
    const id = command.id ?? randomUUID();
    const result: WorkspaceReceipt = { id };
    const voiceId =
      command.kind === 'character'
        ? command.character.voiceId
        : command.kind === 'narrator'
          ? command.voiceId
          : undefined;
    if (
      voiceId?.startsWith('clone:') &&
      (!scope ||
        !db
          .prepare(
            "SELECT 1 FROM voice_versions WHERE voice_id=? AND scope_key=? AND accepted_at IS NOT NULL AND revoked_at IS NULL AND state='ready'"
          )
          .get(voiceId, scope))
    )
      throw new Error('请核对克隆音色及其方舟项目');
    if (voiceId?.startsWith('ark:')) {
      if (!speaker || speaker.id !== voiceId || !/^ark:[a-zA-Z0-9_-]{1,160}$/.test(voiceId))
        throw new Error('请从官方目录中选取音色');
      bindSpeaker(db, speaker, now);
    }
    const existing = db.prepare('SELECT narrator_version_id FROM dramas WHERE id=? AND archived_at IS NULL').get(id);
    if (!existing && !(work && command.id === undefined)) throw new Error('作品不存在');
    switch (command.kind) {
      case 'work': {
        const preset = typeof command.cover === 'string' ? command.cover : null;
        const asset = cover?.(db) ?? null;
        const title = command.title.trim();
        if (existing)
          db.prepare('UPDATE dramas SET title=?,cover_preset=?,cover_id=? WHERE id=?').run(title, preset, asset, id);
        else
          db.prepare('INSERT INTO dramas(id,title,cover_preset,cover_id,created_at,edited_at) VALUES(?,?,?,?,?,?)').run(
            id,
            title,
            preset,
            asset,
            now,
            now
          );
        if (command.book) {
          if (!original) throw new Error('缺少原始文件');
          importBook(db, id, command.book, original(db), now);
        }
        if (command.episode) {
          const { title, script } = command.episode;
          result.episodeIds = [appendEpisodes(db, id, now)(title, script, null, original?.(db) ?? null)];
        }
        break;
      }
      case 'character': {
        const role = command.character;
        const prior =
          role.id &&
          db
            .prepare('SELECT voice_version_id FROM characters WHERE drama_id=? AND id=? AND archived_at IS NULL')
            .get(id, role.id);
        if (role.id !== undefined && !prior) throw new Error('角色不存在');
        const version = selectVersion(
          db,
          role.voiceId,
          prior ? String(prior.voice_version_id) : null,
          development,
          now
        );
        result.characterId = role.id ?? randomUUID();
        if (prior)
          db.prepare('UPDATE characters SET name=?,role=?,voice_version_id=?,description=? WHERE id=?').run(
            role.name.trim(),
            role.role,
            version,
            role.description,
            result.characterId
          );
        else
          db.prepare(
            'INSERT INTO characters(id,drama_id,name,role,voice_version_id,description,created_at) VALUES(?,?,?,?,?,?,?)'
          ).run(result.characterId, id, role.name.trim(), role.role, version, role.description, now);
        break;
      }
      case 'narrator': {
        const version = selectVersion(
          db,
          command.voiceId,
          existing?.narrator_version_id ? String(existing.narrator_version_id) : null,
          development,
          now
        );
        db.prepare('UPDATE dramas SET narrator_version_id=? WHERE id=?').run(version, id);
        break;
      }
      case 'outline':
      case 'confirm': {
        const outline = saveOutline(db, command, now);
        result.episodeIds = outline?.episodeIds;
        if (outline?.repeated) return result;
        break;
      }
      case 'touch':
      case 'source': {
        const changed = editEpisode(db, command, now);
        result.sourceRev = Number(
          db.prepare('SELECT source_rev FROM episodes WHERE id=?').get(command.episodeId)?.source_rev
        );
        if (!changed) return result;
        break;
      }
      case 'archive':
        cancelArchivedTasks(db, id);
        db.prepare('UPDATE dramas SET archived_at=? WHERE id=?').run(now, id);
        return result;
      default:
        throw new Error('未知工作区操作');
    }
    db.prepare('UPDATE dramas SET edited_at=? WHERE id=?').run(now, id);
    const date = new Date(now);
    result.day = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
    db.prepare(
      `INSERT INTO activity(drama_id,local_day,edit_count) VALUES(?,?,1)
      ON CONFLICT(drama_id,local_day) DO UPDATE SET edit_count=edit_count+1`
    ).run(id, result.day);
    return result;
  });
};
