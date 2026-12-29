import { IPC_CHANNELS } from '@soundripple/shared';

import { setThemeMode } from '@/infrastructure/window';

import { handleRendererRequest } from './handle-renderer-request';

/**
 * 注册桌面主题切换请求，由主进程验证参数并同步持久化与窗口外观。
 */
export const registerThemeHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.THEME_SET_MODE, (_win, mode: unknown) => setThemeMode(mode));
};
