import type { StorageProgress, TaskSnapshot } from '@soundripple/shared';
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_CHANNELS } from '@soundripple/shared';
import type { ActiveWindowCloseGuardReason, IpcBridge, WindowCloseGuardReason, WindowState } from '@soundripple/shared';

/**
 * 单独订阅或注销时只更新确认能力，保留主进程已有的忙碌状态。
 */
const syncCloseGuard = (reason?: WindowCloseGuardReason): Promise<void> =>
  ipcRenderer.invoke(
    IPC_CHANNELS.WINDOW_SET_CLOSE_GUARD,
    reason,
    ipcRenderer.listenerCount(IPC_CHANNELS.WINDOW_CLOSE_REQUESTED) > 0
  );

/**
 * 订阅接口同步返回注销函数，单独报告同步失败，避免页面卸载时产生未处理的拒绝。
 */
const syncCloseSubscription = (): void => {
  void syncCloseGuard().catch((error: unknown) => console.error('同步关闭确认订阅失败。', error));
};

/**
 * 仅桥接约定好的操作，订阅回调不向页面传递原始事件或发送方。
 */
const bridge: IpcBridge = {
  voices: {
    clone: (command) => ipcRenderer.invoke(IPC_CHANNELS.VOICES_CLONE, command),
    microphone: (device) => ipcRenderer.invoke(IPC_CHANNELS.VOICES_MICROPHONE, device),
    list: () => ipcRenderer.invoke(IPC_CHANNELS.VOICES_LIST),
    media: (id, kind) => ipcRenderer.invoke(IPC_CHANNELS.VOICES_MEDIA, id, kind),
  },
  settings: {
    read: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_READ),
    apply: (change) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_APPLY, change),
    test: (input) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_TEST, input),
    preflightSpeech: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_PREFLIGHT),
    inspectLocal: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_INSPECT),
    clearCache: (revision) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_CLEAR_CACHE, revision),
    checkUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_CHECK_UPDATES),
    storageStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_STORAGE_STATUS),
    pickRoot: (choice) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_PICK_ROOT, choice),
    onStorageProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, value: StorageProgress): void => listener(value);
      ipcRenderer.on(IPC_CHANNELS.SETTINGS_STORAGE_PROGRESS, handler);
      return () => ipcRenderer.off(IPC_CHANNELS.SETTINGS_STORAGE_PROGRESS, handler);
    },
  },
  /**
   * 仅转交任务快照，隔离原始 IPC 事件。
   */
  tasks: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_LIST),
    start: (input) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_START, input),
    exportMaster: (masterId) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_EXPORT, masterId),
    revealExport: (id) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_REVEAL, id),
    control: (input) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_CONTROL, input),
    clearCompleted: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_CLEAR),
    result: (target) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_RESULT, target),
    onChange: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, snapshot: TaskSnapshot): void => listener(snapshot);
      ipcRenderer.on(IPC_CHANNELS.TASKS_CHANGED, handler);
      return () => {
        ipcRenderer.off(IPC_CHANNELS.TASKS_CHANGED, handler);
      };
    },
  },
  /**
   * 本地创作资料。
   */
  workspace: {
    invalidBindings: (id) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_INVALID_BINDINGS, id),
    reviewContent: (question) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_REVIEW_CONTENT, question),
    suggestSpeaker: (question) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SUGGEST_SPEAKER, question),
    reviewManuscript: ({ id, episodeId, sourceRev, director }) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_REVIEW_MANUSCRIPT, { id, episodeId, sourceRev, director }),
    previewProduction: (target) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PREVIEW_PRODUCTION, target),
    load: (samples) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_LOAD, samples),
    save: (command) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SAVE, command),
  },

  /**
   * 应用运行时信息
   */
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  },

  /**
   * 由主进程应用并持久化的界面主题。
   */
  theme: {
    setMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.THEME_SET_MODE, mode),
  },

  /**
   * 窗口操作
   */
  window: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_STATE),
    /**
     * 只向渲染端传递窗口状态。注销函数通过闭包移除本次订阅注册的包装回调。
     */
    onStateChanged: (listener) => {
      const channel = IPC_CHANNELS.WINDOW_STATE_CHANGED;
      const handler = (_event: Electron.IpcRendererEvent, state: WindowState): void => listener(state);
      ipcRenderer.on(channel, handler);

      return () => {
        ipcRenderer.off(channel, handler);
      };
    },
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
    toggleAlwaysOnTop: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_ALWAYS_ON_TOP),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    setCloseGuard: syncCloseGuard,
    /**
     * 订阅忙碌状态下的关闭拦截通知，返回当前订阅的注销函数。
     */
    onCloseRequested: (listener) => {
      const channel = IPC_CHANNELS.WINDOW_CLOSE_REQUESTED;
      const handler = (_event: Electron.IpcRendererEvent, reason: ActiveWindowCloseGuardReason): void =>
        listener(reason);
      ipcRenderer.on(channel, handler);
      syncCloseSubscription();

      return () => {
        ipcRenderer.off(channel, handler);
        syncCloseSubscription();
      };
    },
    confirmClose: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CONFIRM_CLOSE),
  },

  /**
   * 文件辅助操作
   */
  file: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
    pickOpen: (options) => ipcRenderer.invoke(IPC_CHANNELS.FILE_PICK_OPEN, options),
    pickDirectory: (options) => ipcRenderer.invoke(IPC_CHANNELS.FILE_PICK_DIRECTORY, options),
    pickSave: (options) => ipcRenderer.invoke(IPC_CHANNELS.FILE_PICK_SAVE, options),
    revealInFolder: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.FILE_REVEAL_IN_FOLDER, filePath),
  },
};

contextBridge.exposeInMainWorld('electronAPI', bridge);
