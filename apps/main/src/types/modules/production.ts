import type { ProductionRole, ProductionSegment } from '@soundripple/shared';

/**
 * 仅供主进程与本机作品库线程通信，文件地址不跨越预加载桥。
 */
export type WorkspaceRequest =
  | 'load'
  | 'save'
  | 'tasks'
  | 'clone'
  | 'bindings'
  | 'reviewInput'
  | 'contentInput'
  | 'manuscriptInput'
  | 'production'
  | 'playback'
  | 'exportTitle'
  | 'exportMaster'
  | 'revealExport';

/** 成片及分段共用的台词时间轴。 */
export interface LineTiming {
  /** 按配音稿顺序记录的句首时间，单位毫秒。 */
  startsMs: number[];
  /** 是否有台词缺少直接匹配的字幕起点。 */
  estimated: boolean;
}

/**
 * 保存窗口仅授权这一次写入，路径不从任务表恢复。
 */
export interface MasterExport {
  /** 已按成片版本冻结的同名字幕，关闭同步导出时省略。 */
  lrc?: string;
  /**
   * 本次交付的任务编号。
   */
  id: string;
  /**
   * 当前已验证的成片文件。
   */
  source: string;
  /**
   * 预期音频摘要。
   */
  assetId: string;
  /**
   * 预期文件长度。
   */
  bytes: number;
  /**
   * 系统保存窗口授权的外部文件路径。
   */
  target: string;
}

/**
 * 每段保留编排时的请求，引用已有录音和回执时不得再次生成。
 */
export interface RecordingPart extends ProductionSegment {
  /**
   * 对应本集内该段的实际输入与输出配置。
   */
  key: string;
  /**
   * 角色映射及带署名的正文。
   */
  text: string;
  /**
   * 实际发送的声音顺序。
   */
  references: string[];
  /**
   * 可沿用的历史请求编号。
   */
  attemptId?: string;
  /**
   * 已校验的录音。
   */
  assetId?: string;
  /**
   * 新录前需确认旧请求可能已经扣费。
   */
  risk?: string;
}

/**
 * 工作线程只能提交编排好的声音和台词，或取回受保护回执对应的音频。
 */
type RecordingPayload =
  | { scope: string; action: 'generate'; text: string; references: string[] }
  | { scope: string; action: 'download'; receipt: string };

/** 待执行的录制请求及本机日志上下文。 */
export type RecordingInput = RecordingPayload & {
  /** 仅供本机日志关联任务和清单段号，不发送给语音服务。 */
  taskId: string;
  /** 清单中从一开始的段号。 */
  ordinal: number;
};

/**
 * 队列每次仅领取一个步骤。远程调用关联原尝试，合成只读取有序的本地资产。
 */
export type RecordingWork =
  | (RecordingPayload & { step: number; attempt: string })
  | { action: 'merge'; assets: string[] };

/**
 * 生成与下载分别返回受保护回执和文件内容，密钥只由主进程读取。
 */
export type RecordingResult =
  | { receipt: string; requestId: string; durationMs: number }
  | { audio: Uint8Array; subtitles?: string };

/**
 * 单次调用没有隐式重发，生成结果不确定时必须核账。
 */
export type RecordingProvider = (input: RecordingInput, signal: AbortSignal) => Promise<RecordingResult>;

/**
 * 仅供工作区编排使用。窗口不得接收云端引用与版本资料。
 */
export interface ProductionVoice extends ProductionRole {
  /**
   * 首次确认锁定的音色版本。
   */
  version: string;
  /**
   * 由本地已验收的音色构造的方舟引用。
   */
  reference: string;
}
