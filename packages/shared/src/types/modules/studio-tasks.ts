/**
 * 输入与结果只传原稿区间，原文仍由作品提供。
 */
export interface LineRange {
  /**
   * 原文起点。
   */
  start: number;
  /**
   * 不含终点。
   */
  end: number;
  /**
   * 角色标识或旁白。
   */
  speaker: string;
  /**
   * 需要人工判断的原因。
   */
  issue?: string;
  /**
   * 待确认角色。
   */
  suggestion?: string;
}

/**
 * 单集后台任务目标。
 */
export interface TaskTarget {
  /**
   * 所属作品。
   */
  dramaId: string;
  /**
   * 所属单集。
   */
  episodeId: string;
  /**
   * 原稿版本。
   */
  sourceRev: number;
  /**
   * 本地分析或录制演示。
   */
  mode: 'prepare' | 'record';
}

/**
 * 提交时绑定原稿版本，模拟制作附带已核对区间。
 */
export interface TaskStart extends TaskTarget {
  /**
   * 操作重放时保持不变。
   */
  operationId: string;
  /**
   * 模拟制作的确认范围。
   */
  lines?: LineRange[];
}

/**
 * 任务控制在对应轮次内生效。
 */
export interface TaskControl {
  /**
   * 后台任务标识。
   */
  id: string;
  /**
   * 指令针对的执行轮次。
   */
  run: number;
  /**
   * 排队、停止或失败后的操作。
   */
  action: 'pause' | 'resume' | 'cancel' | 'retry';
}

/**
 * 已取消任务退出当前面板，数据库保留审计记录。
 */
export interface StudioTask extends TaskTarget {
  /**
   * 任务标识。
   */
  id: string;
  /**
   * 当前执行轮次。
   */
  run: number;
  /**
   * 当前状态。
   */
  status: 'queued' | 'running' | 'stopping' | 'paused' | 'blocked' | 'failed' | 'done';
  /**
   * 当前进度百分比。
   */
  progress: number;
  /**
   * 已处理的句数。
   */
  lineCount: number;
  /**
   * 待处理原因。
   */
  reason?: string;
}

/**
 * 每次推送完整的轻量任务列表，版本水位包含已隐藏的变更。
 */
export interface TaskSnapshot {
  /**
   * 持久化变更序号。
   */
  revision: number;
  /**
   * 按排队顺序展示的任务。
   */
  tasks: StudioTask[];
}

/**
 * 主进程维护任务，窗口只发送业务指令。
 */
export interface StudioTasksAPI {
  /**
   * 同步队列。
   */
  list: () => Promise<TaskSnapshot>;
  /**
   * 启动任务。
   */
  start: (input: TaskStart) => Promise<TaskSnapshot>;
  /**
   * 暂停、继续、重试或取消。
   */
  control: (input: TaskControl) => Promise<TaskSnapshot>;
  /**
   * 隐藏已完成记录。
   */
  clearCompleted: () => Promise<TaskSnapshot>;
  /**
   * 查询当前版本的本地分析成果。
   */
  result: (target: TaskTarget) => Promise<LineRange[]>;
  /**
   * 注册状态订阅，返回注销方法。
   */
  onChange: (listener: (snapshot: TaskSnapshot) => void) => () => void;
}
