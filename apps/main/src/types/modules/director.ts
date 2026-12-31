import type { LineRange, StudioTask } from '@soundripple/shared';

/** 编号从 1 开始，仅在同一块原文内有效。 */
export type DirectorPart = [id: number, text: string];

/** 原文中的发声范围及其归属提议。 */
export interface DirectorAttribution {
  /** 本句覆盖的原文结束位置，包含尾随空白。 */
  stop: number;
  /** 模型判断的表达类型。 */
  kind: NonNullable<LineRange['kind']>;
  /** 角色名称或旁白，无法确定时留空。 */
  speaker: string;
  /** 需要人工校对的疑点。 */
  issue?: string;
}

/**
 * 编导只在本地读取这一集的原文。offset 是首个尚未处理的 UTF-16 位置。
 */
export interface DirectorInput {
  /**
   * 已保存的原稿版本。
   */
  source: string;
  /**
   * 已验收范围的右边界。
   */
  offset: number;
  /**
   * 只给编导必要的角色资料，不传音色或授权信息。
   */
  characters: { id: string; name: string; description: string }[];
}

/**
 * 人工勾选的台词共用同一条改派指令。坐标、版本和未选中的原文由工作区保管。
 */
export interface ReviewInput {
  /**
   * 用户要求本次如何调整归属。
   */
  instruction: string;
  /**
   * 可供选择的本剧角色，含标识为 @narrator 的旁白。
   */
  speakers: { id: string; name: string }[];
  /**
   * 仅包含已选台词和当前说话人标识。未定说话人使用空串。
   */
  lines: { text: string; speaker: string }[];
}

/**
 * 编导进程仅处理一次任务。analyze 两轮分析原稿，review 只为当前选区建议一名说话人。
 */
export type DirectorJob =
  | { kind: 'analyze'; input: DirectorInput }
  | { kind: 'content'; input: ReviewInput }
  | { kind: 'review'; input: ReviewInput }
  | { kind: 'cleanup'; input: string[] };

/**
 * 文本模型仅接收当前块的标注任务，无工具权限。
 */
export interface DirectorMessages {
  /**
   * 分析和校对规则。
   */
  system: string;
  /**
   * 含本次待处理原文和边界上下文。
   */
  user: string;
}

/**
 * 经原文切片校验的单块演绎稿，所有位置均相对整集。
 */
export interface DirectorResult {
  /**
   * 下一块起点。
   */
  end: number;
  /**
   * 本次确认有效的逐句提议。
   */
  lines: LineRange[];
}

/** 通知当前片段及已成功对齐的标注，不传原文。 */
export type DirectorReport = (activity: NonNullable<StudioTask['activity']>) => void;

/**
 * 工作区按块派发，scope 只标识用户确认过的模型配置。关闭、归档和暂停都会中止当次调用。
 */
export type DirectorRunner = (
  input: DirectorInput,
  scope: string,
  signal: AbortSignal,
  report: DirectorReport
) => Promise<DirectorResult>;
