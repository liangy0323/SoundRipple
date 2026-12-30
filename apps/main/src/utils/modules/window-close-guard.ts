import type { WindowCloseGuardReason } from '@soundripple/shared';
import type { MessageBoxSyncOptions } from 'electron';

/**
 * 拒绝未约定的状态，防止无效请求意外解除保护。
 */
export const isWindowCloseGuardReason = (value: unknown): value is WindowCloseGuardReason =>
  value === 'none' || value === 'busy';

/**
 * 确认过的请求直接放行，忙碌时按页面响应能力选择确认界面。
 */
export const resolveWindowCloseGuard = (
  reason: WindowCloseGuardReason,
  canCloseWhileBusy: boolean,
  isRendererReady: boolean
): 'allow' | 'renderer' | 'native' => {
  if (canCloseWhileBusy || reason === 'none') return 'allow';
  return isRendererReady ? 'renderer' : 'native';
};

/**
 * macOS 关窗后仍可从程序坞恢复。仅在真正退出时提示后台操作，音色回执不能随本地任务一起暂停。
 */
export const backgroundClosePrompt = (
  platform: NodeJS.Platform,
  quitting: boolean,
  queueBusy: boolean,
  cloneBusy: boolean
): MessageBoxSyncOptions | undefined => {
  if ((!quitting && platform === 'darwin') || (!queueBusy && !cloneBusy)) return;
  return {
    type: 'question',
    title: '后台任务仍在运行',
    message: cloneBusy ? '音色正在处理' : '还有本地任务未完成',
    detail: cloneBusy
      ? '选择等待后，窗口将关闭，应用会在本次音色请求结束并保存状态后退出。请勿强制结束进程。'
      : '退出时保存进度，下次打开应用后自动继续。手动暂停的任务仍保持暂停。',
    buttons: ['最小化并继续', cloneBusy ? '等待并退出' : '保存进度并退出', '返回'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  };
};

/**
 * 页面失去响应时由系统接管确认，取消为默认操作。
 */
export const buildNativeCloseGuardCopy = (): {
  title: string;
  message: string;
  detail: string;
  cancelLabel: string;
  confirmLabel: string;
} => ({
  title: '确认关闭 SoundRipple',
  message: '当前任务尚未完成，确定要关闭窗口吗？',
  detail: '关闭会中断当前任务，未保存的内容可能丢失。',
  cancelLabel: '继续等待',
  confirmLabel: '中断并退出',
});
