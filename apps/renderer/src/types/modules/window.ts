/**
 * 标题栏允许的桌面操作。toggleAlwaysOnTop 切换置顶，minimize 最小化，
 * maximize 在最大化和还原间切换，close 进入主进程的关闭确认流程。
 */
export type WindowAction = 'toggleAlwaysOnTop' | 'minimize' | 'maximize' | 'close';
