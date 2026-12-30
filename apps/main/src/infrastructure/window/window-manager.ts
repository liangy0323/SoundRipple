import { BrowserWindow, screen, shell } from 'electron';
import { IPC_CHANNELS, SPEECH_SETUP_LINKS, THEME_BACKGROUND_COLORS } from '@soundripple/shared';
import type { WindowState } from '@soundripple/shared';

import { observeDevWindow } from '@/infrastructure/logging';
import { persistWindowPlacement, readWindowPlacement } from '@/infrastructure/storage';
import {
  DEV_RENDERER_URL,
  getAppIconPath,
  getPreloadPath,
  getProdRendererIndexPath,
  isDev,
  isTrustedRendererUrl,
  restoreWindowPlacement,
} from '@/utils';

import { attachCloseGuard } from './close-guard';
import { applyInitialTheme } from './theme-service';

/**
 * 持有当前主窗口的引用，窗口关闭时清空，以便应用重新激活时创建新窗口。
 */
let mainWindow: BrowserWindow | null = null;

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
 * 创建并登记主窗口，先挂载关闭保护和状态监听，再加载页面，避免漏掉首屏事件。
 */
const createMainWindow = (): void => {
  const mode = applyInitialTheme();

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

  observeDevWindow(win, mode);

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
  // 仅主窗口顶层页面申请纯音频输入。屏幕捕获、摄像头及嵌入页面均不放行。
  const trusted = (contents: Electron.WebContents | null): boolean =>
    contents === win.webContents && !win.isDestroyed() && isTrustedRendererUrl(win.webContents.getURL());
  win.webContents.session.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(
      trusted(contents) &&
        (permission === 'clipboard-sanitized-write' ||
          (permission === 'media' &&
            details.isMainFrame &&
            isTrustedRendererUrl(details.requestingUrl) &&
            'mediaTypes' in details &&
            details.mediaTypes?.length === 1 &&
            details.mediaTypes[0] === 'audio'))
    );
  });
  win.webContents.session.setPermissionCheckHandler(
    (contents, permission, _origin, details) =>
      trusted(contents) &&
      (permission === 'clipboard-sanitized-write' ||
        (permission === 'media' && details.isMainFrame && details.mediaType === 'audio'))
  );
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (
      isTrustedRendererUrl(win.webContents.getURL()) &&
      Object.values(SPEECH_SETUP_LINKS).some((link) => link === url)
    )
      void shell.openExternal(url).catch(() => undefined);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => {
    if (!isTrustedRendererUrl(event.url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event) => {
    if (!isTrustedRendererUrl(event.url)) event.preventDefault();
  });

  attachCloseGuard(win, () => persistWindowPlacement(win.getNormalBounds(), win.isMaximized()));

  const sendWindowState = (): void => {
    if (!win.webContents.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.WINDOW_STATE_CHANGED, getWindowState(win));
    }
  };
  win.on('maximize', sendWindowState);
  win.on('unmaximize', sendWindowState);
  win.on('always-on-top-changed', sendWindowState);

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
  if (isDev()) {
    void win.loadURL(DEV_RENDERER_URL);
  } else {
    void win.loadFile(getProdRendererIndexPath());
  }
};

/**
 * 冷启动和重新激活共用入口，已有主窗口时只恢复并聚焦，避免重复创建窗口或覆盖引用。
 */
export const openMainWindow = (): void => {
  const win = getMainWindow();
  if (!win || win.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
};
