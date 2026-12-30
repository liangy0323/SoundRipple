/**
 * IPC 通信通道常量表
 *
 * 主进程、Preload 与渲染进程统一引用该常量，避免硬编码字符串漂移。
 */
export const IPC_CHANNELS = {
  /**
   * 读取公开设置。
   */
  SETTINGS_READ: 'settings:read',
  VOICES_CLONE: 'voices:clone',
  VOICES_MICROPHONE: 'voices:microphone',
  VOICES_LIST: 'voices:list',
  VOICES_MEDIA: 'voices:media',
  /**
   * 保存设置。
   */
  SETTINGS_APPLY: 'settings:apply',
  /**
   * 检测模型目录。
   */
  SETTINGS_TEST: 'settings:test',
  /**
   * 检查本机配音凭据。
   */
  SETTINGS_PREFLIGHT: 'settings:preflight',
  /**
   * 检测存储。
   */
  SETTINGS_INSPECT: 'settings:inspect',
  /**
   * 清理已核对的试听缓存。
   */
  SETTINGS_CLEAR_CACHE: 'settings:clear-cache',
  /**
   * 检查应用版本。
   */
  SETTINGS_CHECK_UPDATES: 'settings:check-updates',
  /**
   * 在本机选择工作目录。
   */
  SETTINGS_STORAGE_STATUS: 'settings:storage-status',
  SETTINGS_STORAGE_PROGRESS: 'settings:storage-progress',
  SETTINGS_PICK_ROOT: 'settings:pick-root',
  /**
   * 查询任务。
   */
  TASKS_LIST: 'tasks:list',
  /**
   * 启动任务。
   */
  TASKS_START: 'tasks:start',
  /**
   * 为已发布成片选择导出位置。
   */
  TASKS_EXPORT: 'tasks:export-master',
  /**
   * 定位已成功交付的音频。
   */
  TASKS_REVEAL: 'tasks:reveal-export',
  /**
   * 控制任务。
   */
  TASKS_CONTROL: 'tasks:control',
  /**
   * 清理完成记录。
   */
  TASKS_CLEAR: 'tasks:clear-completed',
  /**
   * 读取本集分析结果。
   */
  TASKS_RESULT: 'tasks:result',
  /**
   * 推送队列变化。
   */
  TASKS_CHANGED: 'tasks:changed',
  /**
   * 打开创作工作区。
   */
  WORKSPACE_LOAD: 'workspace:load',
  /**
   * 提交本地变更。
   */
  WORKSPACE_SAVE: 'workspace:save',
  /**
   * 只读核验本剧实际绑定的声音版本。
   */
  WORKSPACE_INVALID_BINDINGS: 'workspace:invalid-bindings',
  /**
   * 在用户选中的台词内提议说话人。
   */
  WORKSPACE_SUGGEST_SPEAKER: 'workspace:suggest-speaker',
  /** 请求选区内容建议。 */
  WORKSPACE_REVIEW_CONTENT: 'workspace:review-content',
  /**
   * 复核整本导入的疑似站点杂讯及作者附言。
   */
  WORKSPACE_REVIEW_MANUSCRIPT: 'workspace:review-manuscript',
  /**
   * 只读核对本集录制清单。
   */
  WORKSPACE_PREVIEW_PRODUCTION: 'workspace:preview-production',
  /**
   * 获取应用运行时信息（名称、版本、Electron 版本与平台）
   */
  APP_GET_INFO: 'app:get-info',

  /**
   * 切换并保存桌面界面主题。
   */
  THEME_SET_MODE: 'theme:set-mode',

  /**
   * 获取当前窗口的最大化和置顶状态。
   */
  WINDOW_GET_STATE: 'window:get-state',

  /**
   * 最小化当前窗口
   */
  WINDOW_MINIMIZE: 'window:minimize',

  /**
   * 切换最大化或还原当前窗口
   */
  WINDOW_MAXIMIZE: 'window:maximize',

  /**
   * 切换当前窗口的置顶状态。
   */
  WINDOW_TOGGLE_ALWAYS_ON_TOP: 'window:toggle-always-on-top',

  /**
   * 向所属渲染进程同步最大化和置顶状态。
   */
  WINDOW_STATE_CHANGED: 'window:state-changed',

  /**
   * 关闭当前窗口
   */
  WINDOW_CLOSE: 'window:close',

  /**
   * 上报当前渲染进程是否存在正在进行的任务，用于关闭窗口前保护
   */
  WINDOW_SET_CLOSE_GUARD: 'window:set-close-guard',

  /**
   * 主进程在忙碌状态拦截关闭后，通知渲染进程弹出退出确认框
   */
  WINDOW_CLOSE_REQUESTED: 'window:close-requested',

  /**
   * 用户确认中断当前忙碌任务并关闭窗口
   */
  WINDOW_CONFIRM_CLOSE: 'window:confirm-close',

  /**
   * 弹出单选或多选文件对话框。
   */
  FILE_PICK_OPEN: 'file:pick-open',
  /**
   * 选择一个目录，允许在对话框中新建目录。
   */
  FILE_PICK_DIRECTORY: 'file:pick-directory',
  /**
   * 选择保存位置，不写入文件。
   */
  FILE_PICK_SAVE: 'file:pick-save',
  /**
   * 在系统文件管理器中定位已有文件。
   */
  FILE_REVEAL_IN_FOLDER: 'file:reveal-in-folder',
} as const;

/**
 * 标识当前应用的端口转发消息，避免与其他窗口消息混淆。
 */
export const PORT_BRIDGE_TAG = '__soundripple_port__' as const;
