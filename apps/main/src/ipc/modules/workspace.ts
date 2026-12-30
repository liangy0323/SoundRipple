import { app } from 'electron';
import { getMainWindow, setCloneBusyCheck, setQueueBusy } from '@/infrastructure/window';
import { IPC_CHANNELS } from '@soundripple/shared';
import { WorkspaceManager } from '@/modules/workspace/manager';
import { getSettings } from '@/modules/settings';
import { getAppUserDataPath, isDev, isTrustedRendererUrl } from '@/utils';
import { handleRendererRequest } from './handle-renderer-request';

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
  handleRendererRequest(IPC_CHANNELS.TASKS_LIST, () => workspace.request('tasks', { action: 'list' }));
  handleRendererRequest(IPC_CHANNELS.TASKS_START, (_win, input: unknown) =>
    workspace.request('tasks', { action: 'start', input })
  );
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
