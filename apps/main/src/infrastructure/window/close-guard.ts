import { app, dialog } from 'electron';
import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '@soundripple/shared';
import type { WindowCloseGuardReason } from '@soundripple/shared';

import type { WindowCloseGuardState } from '@/types';
import { backgroundClosePrompt, buildNativeCloseGuardCopy, resolveWindowCloseGuard } from '@/utils';

let queueBusy = false;
let isCloneBusy = (): boolean => false;
let quitting = false;
app.on('before-quit', () => {
  quitting = true;
});

/**
 * 忙碌状态以主进程已提交的本地任务为准。
 */
export const setQueueBusy = (busy: boolean): void => {
  queueBusy = busy;
};

/**
 * 关窗时才读取音色请求状态，避免窗口重建或任务队列刷新覆盖正在等待的回执。
 */
export const setCloneBusyCheck = (check: () => boolean): void => {
  isCloneBusy = check;
};

const closeGuards = new WeakMap<BrowserWindow, WindowCloseGuardState>();

const ensureCloseGuard = (win: BrowserWindow): WindowCloseGuardState => {
  let state = closeGuards.get(win);
  if (!state) {
    state = {
      reason: 'none',
      isRendererReady: false,
      canCloseWhileBusy: false,
      quitOnConfirm: false,
      isNativePromptOpen: false,
    };
    closeGuards.set(win, state);
  }
  return state;
};

/**
 * 同步渲染进程上报的任务状态及关闭确认订阅状态。
 */
export const setWindowCloseGuard = (
  win: BrowserWindow,
  reason: WindowCloseGuardReason | undefined,
  hasListener: boolean
): void => {
  const state = ensureCloseGuard(win);
  if (reason !== undefined) state.reason = reason;
  state.isRendererReady = hasListener;
};

/**
 * 用户确认中断忙碌任务后，放行本次窗口关闭并触发真实退出流程。
 */
export const confirmWindowClose = (win: BrowserWindow): void => {
  if (win.isDestroyed()) return;
  const state = ensureCloseGuard(win);
  state.canCloseWhileBusy = true;
  if (state.quitOnConfirm && process.platform === 'darwin') app.quit();
  else win.close();
};

/**
 * 将关闭保护绑定到当前窗口。页面失效时保留忙碌状态，确认交由原生对话框接管。
 * 仅在允许关闭时执行 onAllowed，取消或等待确认时保持原有窗口位置记录。
 */
export const attachCloseGuard = (win: BrowserWindow, onAllowed: () => void): void => {
  const guard = ensureCloseGuard(win);
  // 页面崩溃或重载后不能再接收旧任务的确认事件，保留忙碌状态以便系统兜底。
  const detachPage = (): void => {
    guard.isRendererReady = false;
    guard.canCloseWhileBusy = false;
  };
  win.webContents.on('did-start-navigation', (navigation) => {
    if (navigation.isMainFrame && !navigation.isSameDocument) detachPage();
  });
  win.webContents.on('render-process-gone', detachPage);
  let isResponsive = true;
  win.on('unresponsive', () => {
    isResponsive = false;
  });
  win.on('responsive', () => {
    isResponsive = true;
  });
  win.on('close', (event) => {
    const action = resolveWindowCloseGuard(
      guard.reason,
      guard.canCloseWhileBusy,
      guard.isRendererReady && isResponsive && !win.webContents.isDestroyed()
    );
    if (action !== 'allow') {
      event.preventDefault();
      if (guard.isNativePromptOpen) return;
      guard.quitOnConfirm = quitting;
      quitting = false;
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
      if (action === 'renderer') {
        win.webContents.send(IPC_CHANNELS.WINDOW_CLOSE_REQUESTED, guard.reason);
        return;
      }
      guard.isNativePromptOpen = true;
      const copy = buildNativeCloseGuardCopy();
      void dialog
        .showMessageBox(win, {
          type: 'warning',
          title: copy.title,
          message: copy.message,
          detail: copy.detail,
          buttons: [copy.cancelLabel, copy.confirmLabel],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })
        .then(({ response }) => {
          if (response === 1) confirmWindowClose(win);
        })
        .catch((error: unknown) => console.error('无法显示关闭确认框。', error))
        .finally(() => {
          guard.isNativePromptOpen = false;
        });
      return;
    }
    const prompt = backgroundClosePrompt(process.platform, quitting, queueBusy, isCloneBusy());
    if (prompt) {
      const choice = dialog.showMessageBoxSync(win, prompt);
      if (choice !== 1) {
        event.preventDefault();
        quitting = false;
        guard.canCloseWhileBusy = false;
        if (choice === 0) win.minimize();
        return;
      }
    }
    onAllowed();
  });
};
