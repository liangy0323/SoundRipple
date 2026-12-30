import type { WindowCloseGuardReason } from '@soundripple/shared';

/**
 * 窗口或显示器工作区在虚拟桌面中的矩形，允许多屏产生负坐标。
 */
export interface WindowArea {
  /**
   * 左边界的桌面横坐标，左侧副屏可为负数
   */
  x: number;
  /**
   * 上边界的桌面纵坐标，上方副屏可为负数
   */
  y: number;
  /**
   * 可用区域或窗口的宽度
   */
  width: number;
  /**
   * 可用区域或窗口的高度
   */
  height: number;
}

/**
 * 按可用屏幕范围校正后的窗口布局
 */
export interface WindowPlacement extends WindowArea {
  /**
   * 限制在当前屏幕内的最小宽度
   */
  minWidth: number;
  /**
   * 限制在当前屏幕内的最小高度
   */
  minHeight: number;
  /**
   * 恢复后是否需要最大化
   */
  maximized: boolean;
}

/**
 * 单窗口的关闭保护状态，用于空闲直退与忙碌二次确认。
 */
export interface WindowCloseGuardState {
  /**
   * 渲染进程上报的当前忙碌原因
   */
  reason: WindowCloseGuardReason;
  /**
   * 渲染进程是否已注册关闭确认监听
   */
  isRendererReady: boolean;
  /**
   * 用户确认中断退出后放行本次关闭
   */
  canCloseWhileBusy: boolean;
  /**
   * 等待页面保存时保留本次退出意图，区分 macOS 退出应用与单独关闭窗口。
   */
  quitOnConfirm: boolean;
  /**
   * 兜底原生弹窗是否正在展示，防止重复弹出
   */
  isNativePromptOpen: boolean;
}
