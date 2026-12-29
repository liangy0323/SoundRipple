import { DEFAULT_THEME_MODE } from '@soundripple/shared';
import type { ThemeMode } from '@soundripple/shared';

/**
 * 桌面端读取主进程在创建窗口前设置的 nativeTheme，浏览器预览和服务端渲染使用默认主题。
 * @returns
 */
const getInitialTheme = (): ThemeMode => {
  if (typeof window === 'undefined' || !window.electronAPI) return DEFAULT_THEME_MODE;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const themeMode = ref<ThemeMode>(getInitialTheme());
const isSaving = ref(false);
const hasSaveError = ref(false);

/**
 * 桌面端等待主进程持久化成功再切换，失败时保留原主题并允许重试。
 * 保存期间忽略重复点击，浏览器预览只更新当前页面。
 */
const toggleTheme = async (): Promise<void> => {
  if (isSaving.value) return;
  const nextMode = themeMode.value === 'dark' ? 'light' : 'dark';
  isSaving.value = true;
  hasSaveError.value = false;
  try {
    await window.electronAPI?.theme.setMode(nextMode);
    themeMode.value = nextMode;
  } catch (error) {
    hasSaveError.value = true;
    console.error('主题保存失败。', error);
  } finally {
    isSaving.value = false;
  }
};

const theme = {
  themeMode: readonly(themeMode),
  isSaving: readonly(isSaving),
  hasSaveError: readonly(hasSaveError),
  toggleTheme,
};

/**
 * 向根组件和切换入口提供同一份只读主题状态，写入统一经过 toggleTheme。
 */
export const useTheme = (): typeof theme => theme;
