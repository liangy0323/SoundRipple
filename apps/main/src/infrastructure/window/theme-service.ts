import { BrowserWindow, nativeTheme } from 'electron';
import { DEFAULT_THEME_MODE, THEME_BACKGROUND_COLORS } from '@soundripple/shared';
import type { ThemeMode } from '@soundripple/shared';

import { logDiagnostic } from '@/infrastructure/logging';
import { persistThemeMode, readThemeMode } from '@/infrastructure/storage';

/**
 * 在创建窗口前应用本地偏好，返回与渲染端首屏一致的主题。无有效偏好时使用共享默认值。
 */
export const applyInitialTheme = (): ThemeMode => {
  const saved = readThemeMode();
  const mode = saved === 'light' || saved === 'dark' ? saved : DEFAULT_THEME_MODE;
  nativeTheme.themeSource = mode;
  return mode;
};

/**
 * 先保存偏好，再更新 Chromium 的主题和已经打开的窗口底色。
 *
 * @param mode 来自渲染端的主题值，只有深色与浅色可写入。写入失败时保留当前外观。
 */
export const setThemeMode = (mode: unknown): void => {
  if (mode !== 'dark' && mode !== 'light') {
    throw new Error('不支持的界面主题。');
  }

  persistThemeMode(mode);
  nativeTheme.themeSource = mode;
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.setBackgroundColor(THEME_BACKGROUND_COLORS[mode]);
    }
  }
  logDiagnostic('theme', 'changed', { meta: { mode } });
};
