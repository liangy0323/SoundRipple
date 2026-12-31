import { join } from 'node:path';
import { app, dialog, shell } from 'electron';
import { z } from 'zod';
import { getMainWindow, setCloneBusyCheck, setQueueBusy } from '@/infrastructure/window';
import { IPC_CHANNELS } from '@soundripple/shared';
import { WorkspaceManager } from '@/modules/workspace/manager';
import { getSettings } from '@/modules/settings';
import { getAppUserDataPath, isDev, isTrustedRendererUrl } from '@/utils';
import { handleRendererRequest } from './handle-renderer-request';

const identifier = z.string().trim().min(1).max(128);
const productionTarget = z.strictObject({
  id: identifier,
  episodeId: identifier,
  sourceRev: z.number().int().positive(),
  scriptRev: z.number().int().nonnegative(),
  reviewRev: z.number().int().nonnegative(),
});
const reviewQuestion = productionTarget.extend({
  starts: z.array(z.number().int().nonnegative()).min(1),
  instruction: z.string().trim().min(1),
  director: z.strictObject({ modelId: identifier, model: z.string().min(1), baseUrl: z.string().min(1) }),
});
const manuscriptQuestion = z.strictObject({
  id: identifier,
  episodeId: identifier,
  sourceRev: z.number().int().positive(),
  director: reviewQuestion.shape.director,
});
const recordingStart = z.strictObject({
  dramaId: identifier,
  episodeId: identifier,
  sourceRev: z.number().int().positive(),
  mode: z.literal('record'),
  operationId: identifier,
  recording: z.strictObject({
    token: z.string().regex(/^[a-f0-9]{64}$/),
    scriptRev: z.number().int().nonnegative(),
    reviewRev: z.number().int().nonnegative(),
    confirmed: z.literal(true),
    acceptRisk: z.literal(true).optional(),
  }),
});

/**
 * 工作区目录由主进程决定，开发库与正式库隔离。
 */
export const registerWorkspaceHandlers = (): WorkspaceManager => {
  const development = isDev();
  const workspace = new WorkspaceManager(
    () => getSettings().service,
    getAppUserDataPath(development ? 'workspace-dev' : 'workspace'),
    development,
    (snapshot) => {
      setQueueBusy(snapshot.tasks.some((task) => ['queued', 'running', 'stopping'].includes(task.status)));
      const win = getMainWindow();
      if (win && !win.webContents.isDestroyed() && isTrustedRendererUrl(win.webContents.getURL()))
        win.webContents.send(IPC_CHANNELS.TASKS_CHANGED, snapshot);
    }
  );
  setCloneBusyCheck(() => workspace.cloneBusy);
  handleRendererRequest(IPC_CHANNELS.WORKSPACE_LOAD, (_win, samples: unknown) => workspace.request('load', samples));
  handleRendererRequest(IPC_CHANNELS.WORKSPACE_SAVE, (_win, command: unknown) => workspace.request('save', command));
  handleRendererRequest(IPC_CHANNELS.WORKSPACE_INVALID_BINDINGS, (_win, id: unknown) => {
    if (typeof id !== 'string' || !id.trim() || id.length > 128) throw new Error('作品标识无效');
    return workspace.request('bindings', id);
  });
  handleRendererRequest(IPC_CHANNELS.WORKSPACE_REVIEW_CONTENT, (_win, question: unknown) => {
    const parsed = reviewQuestion.safeParse(question);
    if (!parsed.success || parsed.data.instruction.length > 500 || parsed.data.starts.length > 100)
      throw new Error('请核对模型并选择不超过 100 句。');
    return workspace.reviewContent(parsed.data);
  });
  handleRendererRequest(IPC_CHANNELS.WORKSPACE_SUGGEST_SPEAKER, (_win, question: unknown) => {
    const parsed = reviewQuestion.safeParse(question);
    if (!parsed.success) throw new Error('请重新选择台词并确认模型。');
    return workspace.suggestSpeaker(parsed.data);
  });
  handleRendererRequest(IPC_CHANNELS.WORKSPACE_REVIEW_MANUSCRIPT, (_win, question: unknown) => {
    const parsed = manuscriptQuestion.safeParse(question);
    if (!parsed.success) throw new Error('请重新核对原稿和模型。');
    return workspace.reviewManuscript(parsed.data);
  });
  handleRendererRequest(IPC_CHANNELS.WORKSPACE_PREVIEW_PRODUCTION, (_win, input: unknown) => {
    const target = productionTarget.safeParse(input);
    if (!target.success) throw new Error('请重新核对本集剧本。');
    return workspace.request('production', target.data);
  });
  handleRendererRequest(IPC_CHANNELS.TASKS_LIST, () => workspace.request('tasks', { action: 'list' }));
  handleRendererRequest(IPC_CHANNELS.TASKS_EXPORT, (win, id: unknown) => {
    if (!z.uuid().safeParse(id).success || typeof id !== 'string') throw new Error('请选择已完成的成品。');
    return workspace.exportMaster(id, async (filename, withLrc) => {
      const result = await dialog.showSaveDialog(win, {
        title: withLrc ? '导出成品和同名 LRC 字幕' : '导出成品',
        buttonLabel: '导出',
        message: withLrc ? '保存 WAV 和同名 LRC，已有文件不会被覆盖。' : '原始 WAV 音频，已有文件不会被覆盖。',
        defaultPath: join(app.getPath('music'), filename),
        filters: [{ name: 'WAV 无损音频', extensions: ['wav'] }],
        properties: ['createDirectory', 'dontAddToRecent'],
      });
      return result.canceled || win.isDestroyed() ? null : result.filePath;
    });
  });
  handleRendererRequest(IPC_CHANNELS.TASKS_REVEAL, async (_win, id: unknown) => {
    if (!z.uuid().safeParse(id).success || typeof id !== 'string') throw new Error('请选择已导出的文件。');
    const path = await workspace.revealExport(id);
    shell.showItemInFolder(path);
  });
  handleRendererRequest(IPC_CHANNELS.TASKS_START, (_win, input: unknown) => {
    if (input && typeof input === 'object' && 'mode' in input && input.mode === 'record') {
      const parsed = recordingStart.safeParse(input);
      if (!parsed.success) throw new Error('请核对本集录制范围并确认费用');
      return workspace.request('tasks', { action: 'start', input: parsed.data });
    }
    if (
      !input ||
      typeof input !== 'object' ||
      !('mode' in input) ||
      input.mode !== 'prepare' ||
      'recording' in input ||
      !('director' in input) ||
      !input.director
    )
      throw new Error('请先确认编导模型');
    return workspace.request('tasks', { action: 'start', input });
  });
  handleRendererRequest(IPC_CHANNELS.TASKS_CONTROL, (_win, input: unknown) =>
    workspace.request('tasks', { action: 'control', input })
  );
  handleRendererRequest(IPC_CHANNELS.TASKS_CLEAR, () => workspace.request('tasks', { action: 'clear' }));
  handleRendererRequest(IPC_CHANNELS.TASKS_RESULT, (_win, input: unknown) =>
    workspace.request('tasks', { action: 'result', input })
  );
  let closing = false;
  const shutdown = (event: Electron.Event): void => {
    event.preventDefault();
    if (closing) return;
    closing = true;
    void workspace.close().then(() => {
      app.off('will-quit', shutdown);
      app.quit();
    });
  };
  app.on('will-quit', shutdown);
  return workspace;
};
