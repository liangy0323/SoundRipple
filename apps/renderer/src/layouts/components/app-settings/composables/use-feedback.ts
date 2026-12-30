import type { FeedbackTone, SettingsConfirmation } from '@/types';

/**
 * 设置页统一展示短消息，避免切换面板丢失保存结果。
 */
export const notice = ref<{ message: string; tone: FeedbackTone }>({ message: '', tone: 'info' });

export const toast = {
  success: (message: string): void => {
    Object.assign(notice.value, { message, tone: 'success' });
  },
  error: (message: string): void => {
    Object.assign(notice.value, { message, tone: 'danger' });
  },
  info: (message: string): void => {
    Object.assign(notice.value, { message, tone: 'info' });
  },
};

export const confirmation = shallowRef<SettingsConfirmation>();
let answer: ((confirmed: boolean) => void) | undefined;

/**
 * 关闭对话框或离开设置时按取消处理。
 */
export const resolveConfirmation = (approved: boolean): void => {
  answer?.(approved);
  answer = undefined;
  confirmation.value = undefined;
};

export const confirmDialog = (options: SettingsConfirmation): Promise<boolean> => {
  resolveConfirmation(false);
  confirmation.value = options;
  return new Promise((resolve) => {
    answer = resolve;
  });
};
