import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { MANUSCRIPT_BATCH, planManuscript } from '@soundripple/shared';
import type { ManuscriptQuestion, WorkspaceBook, WorkspaceCommand } from '@soundripple/shared';

/**
 * 只接受按原文顺序排列的非空标题行，偏移使用 JavaScript UTF-16 码元。
 */
const replaceHeadings = (db: DatabaseSync, id: string, text: string, headings: readonly number[]): void => {
  if (!Array.isArray(headings)) throw new Error('缺少目录');
  db.prepare('DELETE FROM chapters WHERE drama_id=?').run(id);
  const add = db.prepare('INSERT INTO chapters(drama_id,start_offset,title) VALUES(?,?,?)');
  let previous = -1;
  for (const start of headings) {
    if (
      !Number.isSafeInteger(start) ||
      start <= previous ||
      start >= text.length ||
      (start && !/[\r\n]/.test(text[start - 1]))
    )
      throw new Error('章节位置无效');
    const line = /^[^\r\n]+/.exec(text.slice(start))?.[0] ?? '';
    const title = line
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/\s+#+$/, '')
      .replace(/^\*\*(.+)\*\*$/, '$1')
      .trim();
    if (!title) throw new Error('章节标题为空');
    add.run(id, start, title);
    previous = start;
  }
};

/**
 * 整本只允许在空作品首次导入。
 */
export const importBook = (db: DatabaseSync, id: string, book: WorkspaceBook, fileId: string, now: number): void => {
  if (
    db.prepare('SELECT 1 FROM episodes WHERE drama_id=?').get(id) ||
    typeof book.text !== 'string' ||
    !book.text.trim() ||
    typeof book.name !== 'string' ||
    !/^[^/\\\0]+\.(txt|docx|md)$/i.test(book.name)
  )
    throw new Error('整本导入条件不满足');
  db.prepare(
    'INSERT INTO manuscripts(drama_id,file_id,file_name,format,original_text,imported_at) VALUES(?,?,?,?,?,?)'
  ).run(id, fileId, book.name, book.name.split('.').pop()!.toLowerCase(), book.text, now);
  replaceHeadings(db, id, book.text, book.headings);
};

/**
 * 返回绑定了同一作品和事务的追加函数。批量分章复用预编译语句。
 */
export const appendEpisodes = (
  db: DatabaseSync,
  id: string,
  now: number
): ((title: string, body: string, start: number | null, file: string | null) => string) => {
  let number = Number(db.prepare('SELECT max(number) AS n FROM episodes WHERE drama_id=?').get(id)?.n);
  const insert = db.prepare(
    'INSERT INTO episodes(id,drama_id,number,title,chapter_start,created_at,last_edit_at) VALUES(?,?,?,?,?,?,?)'
  );
  const source = db.prepare(
    'INSERT INTO episode_sources(episode_id,rev,origin,file_id,body,created_at) VALUES(?,1,?,?,?,?)'
  );
  return (title: string, body: string, start: number | null, file: string | null): string => {
    if (typeof title !== 'string' || typeof body !== 'string' || !body.trim()) throw new Error('单集原稿不能为空');
    const episodeId = randomUUID();
    insert.run(episodeId, id, ++number, title, start, now, start === null ? now : null);
    source.run(episodeId, start !== null ? 'chapter' : file ? 'file' : 'paste', file, body, now);
    return episodeId;
  };
};

/**
 * 确认前核对目录快照。重复确认直接返回之前的映射，不再计入创作。
 */
export const saveOutline = (
  db: DatabaseSync,
  command: Extract<WorkspaceCommand, { kind: 'outline' | 'confirm' }>,
  now: number
): { repeated: boolean; episodeIds: string[] } | undefined => {
  const { id, kind } = command;
  const book = db.prepare('SELECT original_text,confirmed_at FROM manuscripts WHERE drama_id=?').get(id);
  const rows = db.prepare('SELECT start_offset,title FROM chapters WHERE drama_id=? ORDER BY start_offset').all(id);
  const expected = kind === 'outline' ? command.previous : command.headings;
  if (
    !book ||
    !Array.isArray(expected) ||
    expected.length !== rows.length ||
    rows.some((row, i) => row.start_offset !== expected[i])
  )
    throw new Error('目录已变化');
  const text = String(book.original_text);
  if (kind === 'outline') {
    if (book.confirmed_at !== null) throw new Error('目录已确认');
    replaceHeadings(db, id, text, command.headings);
    db.prepare('UPDATE manuscripts SET outline_rev=outline_rev+1 WHERE drama_id=?').run(id);
    return;
  }
  if (!rows.length) throw new Error('没有章节');
  if (book.confirmed_at !== null) {
    return {
      repeated: true,
      episodeIds: db
        .prepare('SELECT id FROM episodes WHERE drama_id=? AND chapter_start IS NOT NULL ORDER BY chapter_start')
        .all(id)
        .map((row) => String(row.id)),
    };
  }
  const { chapters } = planManuscript(text, expected, command.approved);
  const append = appendEpisodes(db, id, now);
  const episodeIds = chapters.map(({ start, script }, i) => append(String(rows[i].title), script, start, null));
  db.prepare('UPDATE manuscripts SET confirmed_at=? WHERE drama_id=?').run(now, id);
  return { repeated: false, episodeIds };
};

/**
 * 只从尚未确认的本剧原稿提取一批候选。窗口不提供正文，目录、作品或数量变化后须重新预览。
 */
export const readManuscriptInput = (db: DatabaseSync, question: ManuscriptQuestion): string[] => {
  const { id, headings, offset, total } = question;
  const book = db
    .prepare(
      `SELECT m.original_text FROM manuscripts m JOIN dramas d ON d.id=m.drama_id
    WHERE m.drama_id=? AND m.confirmed_at IS NULL AND d.archived_at IS NULL`
    )
    .get(id);
  const rows = db.prepare('SELECT start_offset FROM chapters WHERE drama_id=? ORDER BY start_offset').all(id);
  if (
    !book ||
    !rows.length ||
    rows.length !== headings.length ||
    rows.some((row, i) => row.start_offset !== headings[i])
  )
    throw new Error('目录已变化');
  const { candidates } = planManuscript(String(book.original_text), headings);
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= total ||
    offset % MANUSCRIPT_BATCH ||
    total !== candidates.length
  )
    throw new Error('清洗范围已变化');
  return candidates.slice(offset, offset + MANUSCRIPT_BATCH);
};
