import { validSpokenText } from '@soundripple/shared';
import type { WorkspaceCommand, WorkspaceFile, WorkspaceVoice } from '@soundripple/shared';

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): value is string => typeof value === 'string' && !value.includes('\0');
const key = (value: unknown): boolean => text(value) && !!value.trim() && value.length <= 128;
const candidate = (value: unknown): boolean =>
  record(value) &&
  key(value.episodeId) &&
  key(value.name) &&
  Number.isSafeInteger(value.scriptRev) &&
  Number(value.scriptRev) > 0;
const offsets = (value: unknown): boolean => Array.isArray(value) && value.every(Number.isSafeInteger);
const position = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

// 仅润色允许提交逐句替换文本，所有操作都拒绝夹带校对状态字段。
const reviewEdit = (edit: unknown): boolean => {
  if (!record(edit)) return false;
  const fields = Object.keys(edit).length;
  switch (edit.action) {
    case 'restore':
      return fields === 2 && position(edit.start);
    case 'polish':
      return (
        fields === 2 &&
        Array.isArray(edit.changes) &&
        edit.changes.length > 0 &&
        edit.changes.length <= 100 &&
        edit.changes.every(
          (item) => record(item) && Object.keys(item).length === 2 && position(item.start) && validSpokenText(item.text)
        ) &&
        new Set(edit.changes.map((item) => item.start)).size === edit.changes.length
      );
    case 'open':
    case 'skipAuthorNote':
    case 'confirm':
    case 'undo':
      return fields === 1;
    case 'delete':
    case 'assign':
      return (
        (edit.action === 'delete' ? fields === 2 : fields === 3 && key(edit.speaker)) &&
        Array.isArray(edit.starts) &&
        edit.starts.length > 0 &&
        edit.starts.every(position) &&
        new Set(edit.starts).size === edit.starts.length
      );
    case 'split':
      return (
        fields === 5 &&
        position(edit.start) &&
        position(edit.offset) &&
        edit.offset > 0 &&
        key(edit.first) &&
        key(edit.second)
      );
    default:
      return false;
  }
};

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
        (input.candidate === undefined || (role.id === undefined && candidate(input.candidate))) &&
        (role.id === undefined || key(role.id)) &&
        text(role.name) &&
        !!role.name.trim() &&
        role.name.trim() !== '旁白' &&
        text(role.description) &&
        (role.role === 'lead' || role.role === 'supporting') &&
        key(role.voiceId)
      );
    }
    case 'link':
      return key(input.characterId) && candidate(input.candidate);
    case 'review':
      return (
        Object.keys(input).length === 7 &&
        key(input.episodeId) &&
        position(input.sourceRev) &&
        input.sourceRev > 0 &&
        position(input.scriptRev) &&
        position(input.reviewRev) &&
        reviewEdit(input.edit)
      );
    case 'narrator':
      return key(input.voiceId);
    case 'outline':
      return offsets(input.previous) && offsets(input.headings);
    case 'confirm':
      return offsets(input.headings) && (input.approved === undefined || offsets(input.approved));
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
