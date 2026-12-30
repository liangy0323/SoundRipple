import type { DatabaseSync } from 'node:sqlite';
import type { ReviewQuestion } from '@soundripple/shared';
import type { ReviewInput } from '@/types';
import { readPreparation } from './review';

/**
 * 从校对稿反查原文。拒绝跨剧、过期、重复或只命中一部分的选区，避免把其他句子发送给模型。
 */
export const readReviewInput = (db: DatabaseSync, question: ReviewQuestion, content = false): ReviewInput => {
  const { id, episodeId, sourceRev, scriptRev, reviewRev, starts, instruction } = question;
  const row = db
    .prepare(
      `SELECT e.preparation_json, s.body FROM episodes e
    JOIN dramas d ON d.id=e.drama_id AND d.archived_at IS NULL
    JOIN episode_sources s ON e.id=s.episode_id AND s.rev=e.source_rev
    WHERE e.drama_id=? AND e.id=? AND e.source_rev=? AND NOT EXISTS (
      SELECT 1 FROM tasks t WHERE t.episode_id=e.id AND t.status NOT IN ('done','cancelled')
    )`
    )
    .get(id, episodeId, sourceRev);
  if (!row?.preparation_json) throw new Error('未找到当前剧本');
  const current = readPreparation(db, id, episodeId, String(row.preparation_json));
  if (
    (current.stage !== 'review' && !(content && current.stage === 'produce')) ||
    (current.scriptRev ?? 0) !== scriptRev ||
    (current.reviewRev ?? 0) !== reviewRev
  )
    throw new Error('校对稿已变化');
  const selected = new Set(starts);
  const lines = current.lines
    .filter((line) => selected.has(line.start))
    .map(({ start, end, speaker, spokenText }) => ({
      text: spokenText ?? String(row.body).slice(start, end),
      speaker,
    }));
  if (!lines.length || lines.length !== starts.length || selected.size !== starts.length)
    throw new Error('台词选区已变化');
  const speakers = db
    .prepare('SELECT id,name FROM characters WHERE drama_id=? AND archived_at IS NULL ORDER BY id')
    .all(id)
    .map((role) => ({ id: String(role.id), name: String(role.name) }));
  speakers.unshift({ id: '@narrator', name: '旁白' });
  return { instruction, lines, speakers };
};
