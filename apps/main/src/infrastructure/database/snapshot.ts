import type { DatabaseSync } from 'node:sqlite';
import type { WorkspaceDrama, WorkspaceSnapshot, WorkspaceVoice } from '@soundripple/shared';
import { castVersions } from './tasks';
import { readAsset } from './assets';

/**
 * 仅取当前原稿，历史版本不进入渲染进程。
 */
export const readWorkspace = (db: DatabaseSync, root: string): WorkspaceSnapshot => {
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
    WHERE d.archived_at IS NULL ORDER BY d.edited_at DESC, d.id`
    )
    .all();
  const dramas = works.map((row): WorkspaceDrama => {
    const id = String(row.id);
    const source = book.get(id);
    return {
      id,
      dramaTitle: String(row.title),
      editedAt: Number(row.edited_at),
      cover: row.cover_id ? readAsset(db, root, String(row.cover_id)) : (row.cover_preset as WorkspaceDrama['cover']),
      narratorVoiceId: row.voice_id ? String(row.voice_id) : undefined,
      latestAt: row.last_edit_at ? Number(row.last_edit_at) : undefined,
      latestId: row.latest ? String(row.latest) : undefined,
      characters: cast.all(id) as unknown as WorkspaceDrama['characters'],
      episodes: episodes.all(id).map((row) => ({
        id: String(row.id),
        title: String(row.title),
        script: String(row.script),
        sourceRev: Number(row.sourceRev),
        preparation: row.prepared ? preparation(db, id, String(row.prepared)) : undefined,
      })),
      manuscript: source
        ? {
            file: readAsset(db, root, String(source.file_id)),
            name: String(source.file_name),
            text: String(source.original_text),
            headings: outline.all(id).map((item) => Number(item.start_offset)),
            confirmed: source.confirmed_at !== null,
          }
        : undefined,
    };
  });
  return { dramas, voices, activity };
};

/**
 * 制作演示状态与面板记录分开，旧版本配音不再匹配时退回校对。
 */
const preparation = (db: DatabaseSync, id: string, json: string): WorkspaceDrama['episodes'][number]['preparation'] => {
  const { lines, voices, demoDone } = JSON.parse(json);
  if (!voices) return { lines, stage: 'cast' };
  if (voices !== castVersions(db, id, lines)) return { lines, stage: 'review' };
  return { lines, stage: demoDone ? 'done' : 'produce' };
};
