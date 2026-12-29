import type { ThinkingEffort } from '@/types';

/**
 * 各模型共用的思考强度文案。
 */
export const THINKING_EFFORT_LABELS: Readonly<Record<ThinkingEffort, string>> = {
  off: '关闭',
  on: '开启',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
  max: '最高',
};
