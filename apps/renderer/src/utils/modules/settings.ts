/**
 * 为自定义标签页和单选组提供循环方向键导航。只在同组可用按钮之间移动，
 * 通过原生点击复用选择逻辑，Tab 仍由浏览器负责移出组。
 */
export const handleOptionNavigation = (event: KeyboardEvent): void => {
  if (!(event.currentTarget instanceof HTMLElement) || !(event.target instanceof HTMLButtonElement)) return;
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  const current = options.indexOf(event.target);
  if (current < 0) return;
  const next = {
    Home: 0,
    End: options.length - 1,
    ArrowDown: current + 1,
    ArrowRight: current + 1,
    ArrowUp: current - 1,
    ArrowLeft: current - 1,
  }[event.key];
  if (typeof next !== 'number') return;
  event.preventDefault();
  const target = options[(next + options.length) % options.length];
  target.focus();
  target.click();
};

/**
 * 校验字符串是否为有效的 HTTP 或 HTTPS 地址（供接口地址与网络代理校验共用）
 */
export const isValidHttpUrl = (raw: string): boolean => {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !!parsed.hostname &&
      !parsed.username &&
      !parsed.password &&
      parsed.pathname === '/' &&
      !/[\s\\?#]/.test(trimmed)
    );
  } catch {
    return false;
  }
};

/**
 * 格式化缓存字节数为可读容量文本
 */
export const formatStorageSize = (bytes: number): string => {
  const safe = Math.max(0, bytes);
  if (safe === 0) return '0 MB';
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};
