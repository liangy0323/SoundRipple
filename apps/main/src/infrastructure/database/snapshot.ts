import type { DatabaseSync } from 'node:sqlite';
import type {
  UnavailableDrama,
  WorkspaceAssetIssue,
  WorkspaceDrama,
  WorkspaceSnapshot,
  WorkspaceVoice,
} from '@soundripple/shared';
import { readTiming } from './timeline';
import { readPreparation } from './review';
import { findMaster } from './recordings';
import { inspectAsset } from './assets';

/**
 * 仅取当前原稿，历史版本不进入渲染进程。缺少附件的作品只返回恢复信息。
 */
export const readWorkspace = (db: DatabaseSync, root: string, retry?: string): WorkspaceSnapshot => {
  const voices = db
    .prepare(
      `SELECT id, origin AS source, name, coalesce(age_label,'') AS age,
    coalesce(gender_label,'') AS gender, coalesce(description,'') AS style FROM voices
    WHERE archived_at IS NULL ORDER BY rowid`
    )
    .all() as unknown as WorkspaceVoice[];
  const activity = Object.fromEntries(
    db
      .prepare('SELECT local_day, sum(edit_count) AS total FROM activity GROUP BY local_day')
      .all()
      .map((row) => [String(row.local_day), Number(row.total)])
  );
  const cast = db.prepare(`SELECT c.id, c.name, c.role, coalesce(c.description,'') AS description, v.voice_id AS voiceId
    FROM characters c JOIN voice_versions v ON v.id=c.voice_version_id
    WHERE c.drama_id=? AND c.archived_at IS NULL ORDER BY c.rowid`);
  const episodes =
    db.prepare(`SELECT e.id, e.title, e.source_rev AS sourceRev, e.preparation_json AS prepared, s.body AS script FROM episodes e
    JOIN episode_sources s ON e.id=s.episode_id AND s.rev=e.source_rev WHERE e.drama_id=? ORDER BY e.number`);
  const book = db.prepare('SELECT * FROM manuscripts WHERE drama_id=?');
  const outline = db.prepare('SELECT start_offset FROM chapters WHERE drama_id=? ORDER BY start_offset');
  const works = db
    .prepare(
      `SELECT d.*, v.voice_id, e.last_edit_at, e.id AS latest FROM dramas d LEFT JOIN voice_versions v ON v.id=d.narrator_version_id LEFT JOIN episodes e ON e.id=(SELECT id FROM episodes WHERE drama_id=d.id AND last_edit_at IS NOT NULL
    ORDER BY last_edit_at DESC, id LIMIT 1)
    WHERE d.archived_at IS NULL AND (? IS NULL OR d.id = ?) ORDER BY d.edited_at DESC, d.id`
    )
    .all(retry ?? null, retry ?? null);
  const dramas: WorkspaceDrama[] = [];
  const preparation = (id: string, episodeId: string, json: string) => {
    const result = readPreparation(db, id, episodeId, json);
    if (result.stage === 'produce') {
      const masterId = JSON.parse(json).masterId;
      const master = masterId && findMaster(db, root, masterId, episodeId);
      if (master) {
        result.stage = 'done';
        result.master = {
          id: master.id,
          durationMs: master.durationMs,
          ...readTiming(db, root, master.id, master.durationMs),
        };
      }
    }
    return result;
  };
  const unavailable: UnavailableDrama[] = [];
  for (const row of works) {
    const id = String(row.id);
    const dramaTitle = String(row.title);
    const source = book.get(id);
    const issues: WorkspaceAssetIssue[] = [];
    const inspect = (key: string, label: string) => {
      const asset = inspectAsset(db, root, key, label);
      if ('bytes' in asset) return asset;
      issues.push(asset);
    };
    const cover = row.cover_id ? inspect(String(row.cover_id), '作品封面') : undefined;
    const file = source ? inspect(String(source.file_id), '原稿「' + source.file_name + '」') : undefined;
    if (issues.length) {
      unavailable.push({ id, dramaTitle, issues });
      continue;
    }
    dramas.push({
      id,
      dramaTitle,
      editedAt: Number(row.edited_at),
      cover: cover ?? (row.cover_preset as WorkspaceDrama['cover']),
      narratorVoiceId: row.voice_id ? String(row.voice_id) : undefined,
      latestAt: row.last_edit_at ? Number(row.last_edit_at) : undefined,
      latestId: row.latest ? String(row.latest) : undefined,
      characters: cast.all(id) as unknown as WorkspaceDrama['characters'],
      episodes: episodes.all(id).map((row) => ({
        id: String(row.id),
        title: String(row.title),
        script: String(row.script),
        sourceRev: Number(row.sourceRev),
        preparation: row.prepared ? preparation(id, String(row.id), String(row.prepared)) : undefined,
      })),
      manuscript:
        source && file
          ? {
              file,
              name: String(source.file_name),
              text: String(source.original_text),
              headings: outline.all(id).map((item) => Number(item.start_offset)),
              confirmed: source.confirmed_at !== null,
            }
          : undefined,
    });
  }
  return { dramas, voices, activity, ...(unavailable.length ? { unavailable } : {}) };
};
