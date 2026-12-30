import type { WorkspaceCommand, WorkspaceFile, WorkspaceVoice } from '@soundripple/shared';

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): value is string => typeof value === 'string' && !value.includes('\0');
const key = (value: unknown): boolean => text(value) && !!value.trim() && value.length <= 128;
const offsets = (value: unknown): boolean => Array.isArray(value) && value.every(Number.isSafeInteger);
const file = (value: unknown): value is WorkspaceFile =>
  record(value) &&
  value.bytes instanceof ArrayBuffer &&
  value.bytes.byteLength > 0 &&
  text(value.type) &&
  value.type.length <= 128;

/**
 * 只接收开发内置音色的展示字段。
 */
export const isSampleCatalog = (items: unknown): items is WorkspaceVoice[] =>
  Array.isArray(items) &&
  items.every(
    (item) =>
      record(item) &&
      key(item.id) &&
      key(item.name) &&
      (item.source === 'system' || item.source === 'clone') &&
      text(item.age) &&
      text(item.gender) &&
      text(item.style)
  );

/**
 * 在写入受管文件之前校验来自页面的操作及数据形状。版本和归属在事务内核对。
 */
export const isWorkspaceCommand = (input: unknown): input is WorkspaceCommand => {
  if (!record(input) || (!(input.kind === 'work' && input.id === undefined) && !key(input.id))) return false;
  switch (input.kind) {
    case 'work': {
      const { cover, book, episode, title } = input;
      if (!text(title) || !title.trim() || (book !== undefined && episode !== undefined)) return false;
      if (
        cover !== 'door' &&
        cover !== 'letter' &&
        cover !== 'tide' &&
        !(file(cover) && ['image/png', 'image/jpeg', 'image/webp'].includes(cover.type))
      )
        return false;
      if (book !== undefined)
        return record(book) && text(book.name) && file(book.file) && text(book.text) && offsets(book.headings);
      return (
        episode === undefined ||
        (record(episode) &&
          text(episode.title) &&
          text(episode.script) &&
          (episode.file === undefined || file(episode.file)))
      );
    }
    case 'character': {
      const role = input.character;
      return (
        record(role) &&
        (role.id === undefined || key(role.id)) &&
        text(role.name) &&
        text(role.description) &&
        (role.role === 'lead' || role.role === 'supporting') &&
        key(role.voiceId)
      );
    }
    case 'narrator':
      return key(input.voiceId);
    case 'outline':
      return offsets(input.previous) && offsets(input.headings);
    case 'confirm':
      return offsets(input.headings);
    case 'source':
      return key(input.episodeId) && text(input.script);
    case 'touch':
      return key(input.episodeId);
    case 'archive':
      return true;
    default:
      return false;
  }
};
