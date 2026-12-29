import { DEFAULT_THEME_MODE } from '@soundripple/shared';
import type { ThemeMode } from '@soundripple/shared';

/**
 * 桌面端读取主进程在创建窗口前设置的 nativeTheme，浏览器预览和服务端渲染使用默认主题。
 */
const getInitialTheme = (): ThemeMode => {
  if (typeof window === 'undefined' || !window.electronAPI) return DEFAULT_THEME_MODE;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const themeMode = ref<ThemeMode>(getInitialTheme());
const isSaving = ref(false);
const hasSaveError = ref(false);

/**
 * 从点击位置展开新主题，键盘操作从窗口中心展开。动画被跳过时仍应用已保存的主题。
 */
const revealTheme = async (mode: ThemeMode, event?: MouseEvent): Promise<void> => {
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    themeMode.value = mode;
    return;
  }

  const { innerWidth: width, innerHeight: height } = window;
  const x = event?.detail ? event.clientX : width / 2;
  const y = event?.detail ? event.clientY : height / 2;
  const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const origin = `${x}px ${y}px`;

  try {
    const transition = document.startViewTransition(() => {
      themeMode.value = mode;
      // 等根组件同步主题属性和图标后再捕获新画面。
      return nextTick();
    });
    await transition.ready;
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${origin})`, `circle(${radius}px at ${origin})`] },
      {
        duration: 360,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        pseudoElement: '::view-transition-new(root)',
      }
    );
  } catch (error) {
    themeMode.value = mode;
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      console.warn('主题动画不可用，已直接切换。', error);
    }
  }
};

/**
 * 桌面端等待主进程持久化成功再切换，失败时保留原主题并允许重试。
 * 保存期间忽略重复点击，浏览器预览只更新当前页面。
 */
const toggleTheme = async (event?: MouseEvent): Promise<void> => {
  if (isSaving.value) return;
  const nextMode = themeMode.value === 'dark' ? 'light' : 'dark';
  isSaving.value = true;
  hasSaveError.value = false;
  try {
    await window.electronAPI?.theme.setMode(nextMode);
    await revealTheme(nextMode, event);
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
