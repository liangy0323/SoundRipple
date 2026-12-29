import { BrowserWindow, dialog, nativeTheme, screen } from 'electron';
import { IPC_CHANNELS, THEME_BACKGROUND_COLORS } from '@soundripple/shared';
import type { WindowCloseGuardReason, WindowState } from '@soundripple/shared';

import type { WindowCloseGuardState } from '@/types';
import { persistWindowPlacement, readWindowPlacement } from './store-service';
import {
  buildNativeCloseGuardCopy,
  DEV_RENDERER_URL,
  getAppIconPath,
  getPreloadPath,
  getProdRendererIndexPath,
  isDev,
  isTrustedRendererUrl,
  restoreWindowPlacement,
  resolveWindowCloseGuard,
} from '@/utils';

import { getThemeMode } from './theme-service';

/**
 * 持有当前主窗口的引用，窗口关闭时清空，以便应用重新激活时创建新窗口。
 */
let mainWindow: BrowserWindow | null = null;
const closeGuards = new WeakMap<BrowserWindow, WindowCloseGuardState>();

const ensureCloseGuard = (win: BrowserWindow): WindowCloseGuardState => {
  let state = closeGuards.get(win);
  if (!state) {
    state = { reason: 'none', isRendererReady: false, canCloseWhileBusy: false, isNativePromptOpen: false };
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
  win.close();
};

/**
 * 返回当前主窗口。应用尚未创建窗口或窗口已关闭时返回 null。
 */
export const getMainWindow = (): BrowserWindow | null => mainWindow;

/**
 * 读取 Electron 的真实窗口状态，使标题栏按钮与系统操作保持一致。
 *
 * @param win 当前渲染进程所属的窗口。
 */
export const getWindowState = (win: BrowserWindow): WindowState => ({
  isMaximized: win.isMaximized(),
  isAlwaysOnTop: win.isAlwaysOnTop(),
});

/**
 * 创建并登记主窗口，页面准备好后再显示以避免启动白屏。
 *
 * @returns 浏览器窗口实例。调用时窗口已创建，页面仍可能在加载。
 */
export const createMainWindow = (): BrowserWindow => {
  const mode = getThemeMode();
  nativeTheme.themeSource = mode;

  const { maximized: isMaximized, ...placement } = restoreWindowPlacement(
    readWindowPlacement(),
    screen.getPrimaryDisplay().workArea,
    screen.getAllDisplays().map((display) => display.workArea)
  );
  const appIconPath = getAppIconPath();
  const win = new BrowserWindow({
    title: 'SoundRipple',
    ...placement,
    frame: false,
    ...(appIconPath ? { icon: appIconPath } : {}),
    backgroundColor: THEME_BACKGROUND_COLORS[mode],
    show: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Windows 在分数缩放屏幕上创建窗口时会额外调整边框。显示前按实测 DIP 偏差校正一次，
  // 避免把取整误差写回普通窗口尺寸，导致每次重启都继续变大。
  if (process.platform === 'win32') {
    const { x, y, width, height } = placement;
    win.setBounds({ x, y, width, height });
    const actual = win.getBounds();
    if (actual.width !== width || actual.height !== height) {
      win.setBounds({ x, y, width: width + (width - actual.width), height: height + (height - actual.height) });
    }
  }

  // 工作台的 Preload 仅服务当前窗口，拦截网页发起的新窗口、离开工作台的导航与非白名单设备权限。
  win.webContents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });
  win.webContents.session.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'clipboard-sanitized-write';
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    if (!isTrustedRendererUrl(event.url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event) => {
    if (!isTrustedRendererUrl(event.url)) event.preventDefault();
  });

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
    persistWindowPlacement(win.getNormalBounds(), win.isMaximized());
  });

  const sendWindowState = (): void => {
    if (!win.webContents.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.WINDOW_STATE_CHANGED, getWindowState(win));
    }
  };
  win.on('maximize', sendWindowState);
  win.on('unmaximize', sendWindowState);
  win.on('always-on-top-changed', sendWindowState);

  if (isDev()) {
    void win.loadURL(DEV_RENDERER_URL);
  } else {
    void win.loadFile(getProdRendererIndexPath());
  }

  win.once('ready-to-show', () => {
    if (isMaximized) win.maximize();
    win.show();
    // 启动器需要区分进程已创建和主窗口真正可见，单实例退出时不能误报就绪。
    if (isDev() && process.env.SOUNDRIPPLE_DEV_CONSOLE && win.isVisible()) {
      process.stdout.write('[soundripple:window-shown]\n');
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
  return win;
};
