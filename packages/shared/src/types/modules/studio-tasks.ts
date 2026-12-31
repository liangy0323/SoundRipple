import type { ProductionMaster } from './production';

/** 录制诊断独立于计费状态，不包含服务端原文、音频地址或凭据。 */
export interface RecordingDiagnostic {
  /** 生成与取回音频使用不同的服务，下载错误不能触发重录。 */
  action: 'generate' | 'download';
  /** 收到明确错误、连接失败、超时、回包异常或本地回执加密失败。 */
  kind: 'service' | 'network' | 'timeout' | 'response' | 'encryption' | 'interrupted';
  /** 仅收到 HTTP 响应时提供。 */
  statusCode?: number;
  /** 方舟 error.code 原值，保留点分子码。 */
  errorCode?: string;
  /** 供排障使用，不能代替成功回执。 */
  requestId?: string;
}

/**
 * 输入与结果只传原稿区间，原文仍由作品提供。
 */
export interface LineRange {
  /** 仅在用户采纳建议后保存配音用词，原文坐标不变。 */
  spokenText?: string;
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
   * 刚完成分析时随首句交回剧本版本，用于第一次校对提交。
   */
  scriptRev?: number;
  /**
   * 此句的说话人已经人工核对。
   */
  checked?: boolean;
  /**
   * 需要人工判断的原因。
   */
  issue?: string;
  /**
   * 待确认角色。
   */
  suggestion?: string;
  /**
   * 表达方式独立于说话人。旧版本地分句没有此字段。
   */
  kind?: 'narration' | 'dialogue' | 'thought' | 'message' | 'broadcast' | 'note';
  /**
   * 尚未关联到本剧角色的候选名称，不能作为选角标识。
   */
  candidate?: string;
  /**
   * 未关联候选来自哪一版剧本，防止重分析后沿用旧选择。
   */
  candidateRev?: number;
  /**
   * 可追溯到原稿但无需发声的边界和格式标记。
   */
  excluded?: {
    start: number;
    end: number;
    reason: 'quote' | 'label' | 'format' | 'spacing' | 'author-note' | 'deleted';
  }[];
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
   * 原稿分析或音频制作。
   */
  mode: 'prepare' | 'record';
}

/**
 * 提交时绑定原稿版本，模拟制作附带已核对区间。
 */
export interface TaskStart extends TaskTarget {
  /**
   * 用户在确认清单中明确开始。主进程重新生成清单后才允许提交。
   */
  recording?: {
    /**
     * 绑定当前版本、账号、价格和每段的实际录制范围。
     */
    token: string;
    /**
     * 编导稿版本。
     */
    scriptRev: number;
    /**
     * 已确认的人工校对版本。
     */
    reviewRev: number;
    /**
     * 明确同意本次范围和费用。
     */
    confirmed: true;
    /**
     * 上次结果不明或已付费的文件无法取回时，额外确认重复计费风险。
     */
    acceptRisk?: true;
  };
  /**
   * 操作重放时保持不变。
   */
  operationId: string;
  /**
   * 用户在原稿页确认的文本模型。主进程比对已保存设置，绝不按页面给出的地址直接请求。
   */
  director?: {
    modelId: string;
    baseUrl: string;
    model: string;
  };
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
export interface StudioTask extends Omit<TaskTarget, 'mode'> {
  /**
   * 导出只读已发布成片，不能通过普通制作入口发起。
   */
  mode: TaskTarget['mode'] | 'export';
  /**
   * 成品导出只展示版本和文件名，外部目标路径始终留在主进程。
   */
  delivery?: {
    /**
     * 保存时选中的成片版本。
     */
    masterId: string;
    /**
     * 系统保存窗口确认的文件名。
     */
    filename: string;
  };
  /**
   * 真实制作进度只统计已经取得并核验的片段。
   */
  recording?: {
    /** 最近一次失败的脱敏诊断，旧任务可能没有。 */
    diagnostic?: RecordingDiagnostic;
    /**
     * 已就绪段数，含沿用录音。
     */
    completed: number;
    /**
     * 清单总段数。
     */
    total: number;
    /**
     * 当前实际处理的段号，从一计数。
     */
    ordinal?: number;
    /**
     * 已发送的当前段请求起始时间。
     */
    since?: number;
    /**
     * 本段第一句的序号。
     */
    firstLine?: number;
    /**
     * 本段最后一句的序号。
     */
    lastLine?: number;
    /**
     * 本段角色署名，不含台词与云端标识。
     */
    roles?: string[];
    /**
     * 等待派发、请求中、下载中或本地合成。
     */
    phase: 'waiting' | 'recording' | 'download' | 'merging';
    /**
     * 本次已收到用量回执的计费毫秒数。
     */
    durationMs: number;
    /**
     * 仅在发布成功时存在。
     */
    master?: ProductionMaster;
  };
  /**
   * 使用文本模型分析的任务需明确授权后继续，旧本地任务沿用原恢复方式。
   */
  directed?: boolean;
  /** 本轮正在处理的原稿区间和两次独立标注的完成状态。只传位置，不传原稿或模型输出。 */
  activity?: {
    start: number;
    end: number;
    since: number;
    analyzed: boolean;
    reviewed: boolean;
  };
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
   * 选择外部保存位置，取消时返回空值，不创建任务。
   */
  exportMaster: (masterId: string) => Promise<TaskSnapshot | null>;
  /**
   * 在文件管理器中定位已交付的成品，参数为导出任务编号。
   */
  revealExport: (id: string) => Promise<void>;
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
