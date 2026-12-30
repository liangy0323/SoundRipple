import type { StudioTask } from '@soundripple/shared';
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
   * 分析完成只进入选角，整集制作完成才进入导出。
   */
  mode: 'prepare' | 'record';
  /**
   * 暂停时保留进度。
   */
  status: StudioTask['status'];
  /**
   * 本地演示进度，范围为 0 至 100。
   */
  progress: number;
  /**
   * 本地分句结果只展示数量，全部处理结束前不写入工作稿。
   */
  lineCount: number;
}

/**
 * 演绎稿只记录分句与归属，正文始终可追溯到原稿。
 */
export interface ScriptLine {
  /**
   * 原文中的起始字符偏移，拆分时原前半句保持不变。
   */
  start: number;
  /**
   * 未经改写的原文片段。
   */
  text: string;
  /**
   * 空值表示说话人尚未确定。
   */
  speaker: string;
  /**
   * 需要人工核对的原因。
   */
  issue?: string;
  /**
   * 从上下文匹配到的角色，供作者选择。
   */
  suggestion?: string;
  /**
   * 用户已手动判定，修正后应保留。
   */
  checked?: boolean;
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
  /**
   * 仅保留本次应用会话的制作进度。
   */
  stage: StudioStage;
  /**
   * 依照原文顺序排列的演绎稿。
   */
  lines: readonly ScriptLine[];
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
   * 演示任务进度，空值表示空闲。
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
   * 保留编辑后的本集原稿。
   */
  handleScript: (script: string) => void;
  /**
   * 按校对结果推进当前步骤。
   */
  handleNext: () => void;
  /**
   * 更换一组台词的归属。
   */
  handleAssign: (starts: number[], speaker: string) => void;
  /**
   * 提交逐句校对变更。
   */
  handleChange: (lines: ScriptLine[]) => void;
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
