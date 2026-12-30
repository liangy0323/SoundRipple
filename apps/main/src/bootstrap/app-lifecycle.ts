import { app, dialog } from 'electron';

import { DEV_APP_USER_MODEL_ID, ENABLE_DEV_LOGS, PROD_APP_USER_MODEL_ID } from '@/constants';
import { flushDevLogs, initDevLogs, logDiagnostic } from '@/infrastructure/logging';
import { registerPlaybackScheme } from '@/infrastructure/playback';
import { openMainWindow } from '@/infrastructure/window';
import { registerIpcHandlers } from '@/ipc';
import { isDev } from '@/utils';

/**
 * 在窗口关闭保护已放行后收尾，重复退出请求共用同一次写盘，最多等待一秒。
 */
const setupLogShutdown = (): void => {
  let isDraining = false;
  const handleWillQuit = (event: Electron.Event): void => {
    event.preventDefault();
    if (isDraining) return;
    isDraining = true;
    logDiagnostic('app', 'quit');
    const finish = (): void => {
      isDraining = false;
      app.off('will-quit', handleWillQuit);
      app.quit();
    };
    const timeout = setTimeout(finish, 1000);
    void flushDevLogs().then(() => {
      clearTimeout(timeout);
      if (isDraining) finish();
    });
  };
  app.on('will-quit', handleWillQuit);
};

/**
 * 只有主实例可以初始化本地服务。先注册 IPC 再开放窗口入口，避免启动期间重复建窗。
 */
export const startMainApplication = (): void => {
  app.setAppUserModelId(isDev() ? DEV_APP_USER_MODEL_ID : PROD_APP_USER_MODEL_ID);
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  registerPlaybackScheme();
  if (initDevLogs(app.isPackaged, process.env, ENABLE_DEV_LOGS)) setupLogShutdown();

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  void app
    .whenReady()
    .then(() => {
      registerIpcHandlers();
      openMainWindow();
      app.on('second-instance', openMainWindow);
      app.on('activate', openMainWindow);
      app.once('will-quit', () => {
        app.off('second-instance', openMainWindow);
        app.off('activate', openMainWindow);
      });
    })
    .catch((error: unknown) => {
      logDiagnostic('app', 'startup-failed');
      console.error('SoundRipple 启动失败。', error);
      dialog.showErrorBox('无法启动 SoundRipple', '工作台初始化失败，请检查本地配置和数据目录的读写权限后重试。');
      app.quit();
    });
};
