import type {
  ChatModelSettings,
  ContentSuggestion,
  LineRange,
  ProductionMaster,
  StudioTask,
} from '@soundripple/shared';
import type { ComputedRef, Ref } from 'vue';

/**
 * 制作台中最近一次完成操作后的阶段。
 */
export type StudioStage = 'source' | 'cast' | 'review' | 'produce' | 'done';

/**
 * 桌面任务具有持久标识，开发样例只在当前窗口演示。
 */
export interface EpisodeTask {
  /**
   * 导出任务固定已发布的成片版本，页面只显示文件名。
   */
  delivery?: StudioTask['delivery'];
  /**
   * 主进程已核验的段数、当前步骤和成片信息。旧演示任务不含此项。
   */
  recording?: StudioTask['recording'];
  /**
   * 外发分析任务的暂停与重试需提示模型用量。
   */
  directed?: boolean;
  /** 仅运行中的编导请求提供当前段信息。 */
  activity?: StudioTask['activity'];
  /**
   * 主进程任务标识。
   */
  id?: string;
  /**
   * 桌面任务绑定的原稿版本。开发样例不读取本地分析结果。
   */
  sourceRev?: number;
  /**
   * 当前轮次。
   */
  run?: number;
  /**
   * 失败或停止原因。
   */
  reason?: string;
  /**
   * 所属作品。
   */
  dramaId: string;
  /**
   * 作品内的单集标识。
   */
  episodeId: string;
  /**
   * 分析与制作推进剧集阶段，导出只交付已经完成的音频。
   */
  mode: StudioTask['mode'];
  /**
   * 暂停时保留进度。
   */
  status: StudioTask['status'];
  /**
   * 编导只统计已完成复核的原稿比例，范围为 0 至 100。
   */
  progress: number;
  /**
   * 已整理的句数，全部处理结束前不写入工作稿。
   */
  lineCount: number;
}

/**
 * 演绎稿只记录分句与归属，正文始终可追溯到原稿。
 */
export interface ScriptLine extends Omit<LineRange, 'end'> {
  /** 已采用配音改稿时保留原句以供对照。 */
  originalText?: string;
  /**
   * 未经改写的原文片段。
   */
  text: string;
}

/**
 * 制作台和纯文本导出共享的逐句展示内容。
 */
export interface ScriptRow {
  /**
   * 原文中的唯一位置。
   */
  start: number;
  /**
   * 已匹配的说话人或待确认的候选名称。
   */
  label: string;
  /**
   * 确认前的语义类型。
   */
  kind: string;
  /**
   * 原文切片。
   */
  text: string;
  /**
   * 未确认原因及备选人物。
   */
  issue?: string;
}

/**
 * 作品级角色与独立旁白的统一展示信息。
 */
export interface StudioSpeaker {
  /**
   * 作品内的角色标识。
   */
  id: string;
  /**
   * 对外显示的角色名称。
   */
  name: string;
  /**
   * 引用音色库中的唯一标识。
   */
  voiceId: string;
}

/**
 * 与本集绑定的会话内容。
 */
export interface EpisodeSession {
  /** 本集正文提取状态，建议仅包含原稿行号。 */
  extraction?: 'pending' | 'failed' | 'confirmed' | readonly number[];
  /**
   * 仅引用本集当前稿已发布的成片，清除任务列表不影响回听。
   */
  master?: ProductionMaster;
  /**
   * 从当前剧本和最近一次确认恢复的制作进度。
   */
  stage: StudioStage;
  /**
   * 发布剧本与校对分别计数，旧窗口不能覆盖重新分析的新稿。
   */
  scriptRev?: number;
  /**
   * 每次校对成功写入后的版本号。
   */
  reviewRev?: number;
  /**
   * 写入失败时保留上一次已保存的台词并提示重新读取。
   */
  reviewError?: boolean;
  /**
   * 依照原文顺序排列的演绎稿。
   */
  lines: readonly ScriptLine[];
  /**
   * 已完成任务的本地读取状态。读取异常时只允许重新读取，不重复调用模型。
   */
  result?: 'reading' | 'failed';
  /**
   * 记录确认台词归属时的逐句选声，用于检测换声。
   */
  voiceSnapshot: string;
  /**
   * 保留本集对话，切换剧集时相互隔离。
   */
  messages: readonly { question: string; answer: string }[];
  /**
   * 允许撤销最近一次校对操作。
   */
  previous?: readonly ScriptLine[];
}

/**
 * 当前集的内容复核状态，建议绑定发出请求时的台词版本。
 */
export interface ContentReviewActions {
  /** 当前阶段允许复核。 */
  editable: ComputedRef<boolean>;
  /** 设置中当前可用的文本模型。 */
  model: ComputedRef<ChatModelSettings | null>;
  /** 收到明确输入审核码的录制段。 */
  rejected: ComputedRef<[number, number] | undefined>;
  /** 本地提示的原文位置。 */
  riskStarts: ComputedRef<number[]>;
  /** 正在发出的编导问题。 */
  pending: Ref<string>;
  /** 当前建议和送审时的序号、原句。 */
  proposals: Ref<(ContentSuggestion & { start: number; before: string; number: number })[]>;
  /** 用户勾选的原文位置。 */
  accepted: Ref<number[]>;
  /** 放弃本轮建议。 */
  discard: () => void;
  /** 结束受阻任务并复核该段。 */
  reviewRejected: () => void;
  /** 复核勾选或本地提示的台词。 */
  reviewSelection: () => void;
  /** 分发编导和本地指令。 */
  command: (text: string) => void;
  /** 保存勾选的建议。 */
  apply: () => Promise<void>;
}

/**
 * 同一制作台共用的操作与校验状态。
 */
export interface EpisodeActions {
  /**
   * 单集所属会话，独立于页面的挂载周期。
   */
  session: EpisodeSession;
  /**
   * 当前引用的台词位置。
   */
  selected: Ref<number[]>;
  /**
   * 当前任务进度，空值表示空闲。
   */
  busy: ComputedRef<number | undefined>;
  /**
   * 暂停和恢复共用当前任务。
   */
  task: ComputedRef<EpisodeTask | undefined>;
  /**
   * 是否正在确认录制范围。
   */
  confirming: Ref<boolean>;
  /**
   * 作品的旁白和角色。
   */
  speakers: ComputedRef<StudioSpeaker[]>;
  /**
   * 有疑问的台词数。
   */
  issues: ComputedRef<number>;
  /**
   * 出场但未完成选声的角色。
   */
  missing: ComputedRef<string[]>;
  /**
   * 已有校对稿中仍有可独立略过的篇末附言。
   */
  canSkipAuthorNote: ComputedRef<boolean>;
  /**
   * 保留编辑后的本集原稿。
   */
  handleScript: (script: string) => void;
  /**
   * 按校对结果推进当前步骤。
   */
  handleNext: () => Promise<void>;
  /**
   * 更换一组台词的归属。
   */
  handleAssign: (starts: number[], speaker: string) => Promise<boolean>;
  /**
   * 仅提交分界和左右两侧的角色，正文从原稿按位置读取。
   */
  handleSplit: (start: number, offset: number, first: string, second: string) => void;
  /**
   * 按原文位置移除一组台词，至少保留一句。
   */
  handleDelete: (starts: number[]) => void;
  /**
   * 手动略过篇末附言，保留其他台词的校对结果。
   */
  handleSkipAuthorNote: () => void;
  /**
   * 撤回整集确认，保留已核对的台词和归属。
   */
  handleReopen: () => void;
  /**
   * 恢复上一次逐句修改。
   */
  handleUndo: () => void;
  /**
   * 解析本地演示指令。
   */
  handleCommand: (value: string) => void;
  /**
   * 开始已确认的本地制作演示。
   */
  handleStart: () => void;
  /**
   * 取消演示并保持当前步骤。
   */
  handleCancel: () => void;
}
