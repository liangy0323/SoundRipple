import type { WorkspaceCommand, WorkspaceDrama, WorkspaceFile, WorkspaceReceipt } from '@soundripple/shared';
import type { Drama } from '@/types';

/**
 * 从本地时间戳生成编辑文案。
 */
export const editLabel = (timestamp: number): string => {
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  return minutes < 1
    ? '刚刚编辑'
    : minutes < 60
      ? minutes + ' 分钟前编辑'
      : new Date(timestamp).toLocaleString('zh-CN') + ' 编辑';
};

const serialize = async (file: Blob): Promise<WorkspaceFile> => ({ type: file.type, bytes: await file.arrayBuffer() });

/**
 * 恢复界面所需的浏览器文件对象。最近编辑文案从时间戳派生。
 */
export const restoreDrama = (saved: WorkspaceDrama): Drama => {
  const { cover, manuscript, editedAt, episodes, ...drama } = saved;
  return {
    ...drama,
    edited: editLabel(editedAt),
    cover: typeof cover === 'string' ? cover : new Blob([cover.bytes], { type: cover.type }),
    manuscript: manuscript && {
      file: new File([manuscript.file.bytes], manuscript.name, { type: manuscript.file.type }),
      text: manuscript.text,
      headings: manuscript.headings,
      confirmed: manuscript.confirmed,
    },
    episodes: episodes.map(({ id, title, script }, index) => ({
      id,
      script,
      episodeTitle: '第' + (index + 1) + '集' + (title ? ' · ' + title : ''),
    })),
  };
};

/**
 * 按界面一次操作生成单条命令。改目录与选角时不重复传输整本原稿。
 */
export const dramaCommand = async (item: Drama, before?: Drama, file?: File): Promise<WorkspaceCommand> => {
  const { id, manuscript, narratorVoiceId, cover } = item;
  if (before) {
    if (manuscript && before.manuscript && manuscript !== before.manuscript) {
      const { headings } = manuscript;
      return manuscript.confirmed
        ? { kind: 'confirm', id, headings, ...(manuscript.approved ? { approved: [...manuscript.approved] } : {}) }
        : { kind: 'outline', id, headings, previous: before.manuscript.headings };
    }
    if (narratorVoiceId && narratorVoiceId !== before.narratorVoiceId)
      return { kind: 'narrator', id, voiceId: narratorVoiceId };
    const role = item.characters.find((row, index) => row !== before.characters[index]);
    if (role)
      return {
        kind: 'character',
        id,
        character: { ...role, id: before.characters.find((row) => row.id === role.id)?.id },
      };
  }
  const command: Extract<WorkspaceCommand, { kind: 'work' }> = {
    kind: 'work',
    id: before?.id,
    title: item.dramaTitle,
    cover: typeof cover === 'string' ? cover : await serialize(cover),
  };
  if (manuscript && !before?.manuscript) {
    command.book = {
      name: manuscript.file.name,
      file: await serialize(manuscript.file),
      text: manuscript.text,
      headings: manuscript.headings,
    };
  }
  if (item.episodes.length > (before?.episodes.length ?? 0)) {
    const episode = item.episodes[item.episodes.length - 1];
    command.episode = {
      title: episode.episodeTitle.replace(/^第\d+集(?: · )?/u, ''),
      script: episode.script ?? '',
      file: file && (await serialize(file)),
    };
  }
  return command;
};

/**
 * 新建时界面只用临时标识，提交成功后统一换成主进程分配的标识。
 */
export const applyReceipt = (item: Drama, result: WorkspaceReceipt, before?: Drama): Drama => {
  const saved = { ...item, id: result.id, edited: '刚刚编辑' };
  if (result.characterId && item.characters.length > (before?.characters.length ?? 0)) {
    saved.characters = item.characters.map((role, index) =>
      index === item.characters.length - 1 ? { ...role, id: result.characterId! } : role
    );
  }
  if (result.episodeIds) {
    const count = before?.episodes.length ?? 0;
    saved.episodes = item.episodes.map((episode, index) => {
      if (index < count) return episode;
      const id = result.episodeIds![index - count];
      if (episode.id === item.latestId) {
        saved.latestId = id;
        saved.latestAt = Date.now();
      }
      return { ...episode, id };
    });
  }
  return saved;
};
