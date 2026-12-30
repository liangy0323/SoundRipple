import type { LineRange, TaskStart } from './studio-tasks';
import type { ProductionMaster, ProductionPreview, ProductionTarget } from './production';

/**
 * 受管文件只传内容，不接收磁盘路径。
 */
export interface WorkspaceFile {
  /**
   * 文件内容。
   */
  bytes: ArrayBuffer;
  /**
   * MIME 类型。
   */
  type: string;
}

/**
 * 自定义封面或内置封面。
 */
export type WorkspaceCover = 'door' | 'letter' | 'tide' | WorkspaceFile;

/**
 * 可供选角的本地音色条目。
 */
export interface WorkspaceVoice {
  /**
   * 音色标识。
   */
  id: string;
  /**
   * 音色来源。
   */
  source: 'system' | 'clone';
  /**
   * 名称。
   */
  name: string;
  /**
   * 原始年龄标签。
   */
  age: string;
  /**
   * 原始性别标签。
   */
  gender: string;
  /**
   * 声音描述。
   */
  style: string;
}

/** 公开目录仅包含选角资料，资源地址由主进程保管。 */
export interface ArkVoice extends WorkspaceVoice {
  source: 'system';
  hasAvatar: boolean;
  hasSample: boolean;
}

/** 资料留在本机，云端只使用随机文件名。 */
export interface CloneProfile {
  name: string;
  age: string;
  gender: string;
  style: string;
  avatar?: string;
}

export type CloneStage =
  | 'registering'
  | 'processing'
  | 'ready'
  | 'failed'
  | 'generating'
  | 'download'
  | 'trial'
  | 'saved'
  | 'deleting'
  | 'removed';

export interface CloneSummary extends CloneProfile {
  id: string;
  stage: CloneStage;
  /**
   * 有已下载的试听时，始终与当前可回放音频对应。
   */
  line: string;
  /**
   * 重新生成尚待核账或下载，原试听仍可回放和保存。
   */
  pendingLine?: string;
  /**
   * 同一句台词再次生成后区分不同音频，首次和旧版试听没有此值。
   */
  trialRevision?: number;
  durationMs?: number;
  references: string[];
  available: boolean;
  sameAccount: boolean;
  busy: boolean;
}

export type CloneCommand =
  | { action: 'list' }
  | { action: 'register'; profile: CloneProfile; sample: WorkspaceFile; consent: true }
  | { action: 'edit'; id: string; profile: CloneProfile }
  | { action: 'generate'; id: string; line: string; confirmed: true }
  | { action: 'accept'; id: string; line: string; trialRevision?: number; confirmed: true }
  | { action: 'remove'; id: string; confirmed: true }
  | { action: 'check'; id: string; automatic?: boolean }
  | { action: 'download' | 'reconcile'; id: string };

export interface CloneResult {
  items: CloneSummary[];
  id?: string;
  error?: string;
}

export interface VoiceAPI {
  clone: (command: CloneCommand) => Promise<CloneResult>;
  microphone: (device?: { label: string; defaultInput: boolean }) => Promise<string>;
  list: () => Promise<{ voices: ArkVoice[]; needsProfile: boolean }>;
  media: (id: string, kind: 'avatar' | 'sample' | 'source') => Promise<WorkspaceFile>;
}

/**
 * 作品内的配音角色。
 */
export interface WorkspaceCharacter {
  /**
   * 角色标识。
   */
  id: string;
  /**
   * 角色名称。
   */
  name: string;
  /**
   * 剧中定位。
   */
  role: 'lead' | 'supporting';
  /**
   * 绑定声音。
   */
  voiceId: string;
  /**
   * 简介。
   */
  description: string;
}

/**
 * 未修改的整本原稿及当前目录。
 */
export interface WorkspaceBook {
  /**
   * 保留导入时的文件名。
   */
  name: string;
  /**
   * 原始文件。
   */
  file: WorkspaceFile;
  /**
   * 提取正文。
   */
  text: string;
  /**
   * 标题行起点。
   */
  headings: readonly number[];
}

/**
 * 当前有效剧集内容。
 */
export interface WorkspaceEpisode {
  /**
   * 不含集号的标题。
   */
  title: string;
  /**
   * 当前原稿。
   */
  script: string;
}

/**
 * 原稿正文只从单集读取。校对前后各保存一组原文区间，允许撤销最近一次编辑。
 */
export interface WorkspacePreparation {
  /**
   * 只关联当前版本已发布、可播放的成片。
   */
  master?: ProductionMaster;
  /**
   * 当前校对结果，按原文顺序排列。
   */
  lines: LineRange[];
  /**
   * 返回制作台时恢复到哪一步。
   */
  stage: 'cast' | 'review' | 'produce' | 'done';
  /**
   * 已通过编导分析，区别于旧版本地分句。
   */
  directed?: boolean;
  /**
   * 当前发布的编导稿版本。
   */
  scriptRev?: number;
  /**
   * 当前剧本内的校对版本，未编辑时为零。
   */
  reviewRev?: number;
  /**
   * 最近一次分配或拆分前的台词。
   */
  previous?: LineRange[];
}

/**
 * 仅润色操作可提交配音用词，其他编辑仍只使用原文位置和说话人。
 */
export type ReviewEdit =
  | { action: 'polish'; changes: { start: number; text: string }[] }
  | { action: 'restore'; start: number }
  | { action: 'open' | 'undo' | 'confirm' | 'skipAuthorNote' }
  | { action: 'delete'; starts: number[] }
  | { action: 'assign'; starts: number[]; speaker: string }
  | { action: 'split'; start: number; offset: number; first: string; second: string };

/**
 * 打开工作区时恢复的作品。
 */
export interface WorkspaceDrama {
  /**
   * 作品标识。
   */
  id: string;
  /**
   * 作品名称。
   */
  dramaTitle: string;
  /**
   * 当前封面。
   */
  cover: WorkspaceCover;
  /**
   * 最后编辑时间。
   */
  editedAt: number;
  /**
   * 最近编辑的单集。
   */
  latestId?: string;
  /**
   * 最近一次单集编辑的时间。
   */
  latestAt?: number;
  /**
   * 单集按集号排列。
   */
  episodes: (WorkspaceEpisode & {
    id: string;
    sourceRev: number;
    preparation?: WorkspacePreparation;
  })[];
  /**
   * 整本原稿。
   */
  manuscript?: WorkspaceBook & { confirmed: boolean };
  /**
   * 角色与选声。
   */
  characters: WorkspaceCharacter[];
  /**
   * 旁白独立选声。
   */
  narratorVoiceId?: string;
}

/**
 * 只报告已登记的受管文件名，供用户从原位置恢复备份。
 */
export interface WorkspaceAssetIssue {
  /**
   * 封面或含导入文件名的原稿说明。
   */
  label: string;
  /**
   * 作品库 assets 目录中的文件名。索引异常时不得使用或转发不可信路径。
   */
  key?: string;
  /**
   * 文件缺失、内容损坏、当前无权读取或附件索引异常。
   */
  reason: 'missing' | 'damaged' | 'unreadable' | 'invalid';
}

/**
 * 附件恢复前只提供作品标识及故障信息，禁止以空作品覆盖原记录。
 */
export interface UnavailableDrama {
  /**
   * 对应原作品标识。
   */
  id: string;
  /**
   * 列表中保留原作品名称。
   */
  dramaTitle: string;
  /**
   * 本次未通过检查的所有封面与整本原稿。
   */
  issues: WorkspaceAssetIssue[];
}

/**
 * 打开本地工作区时的当前数据。
 */
export interface WorkspaceSnapshot {
  /**
   * 可正常加载的未归档作品。
   */
  dramas: WorkspaceDrama[];
  /**
   * 暂时无法打开的作品。附件正常时省略。
   */
  unavailable?: UnavailableDrama[];
  /**
   * 可用声音。
   */
  voices: WorkspaceVoice[];
  /**
   * 按本地日期汇总的编辑次数。
   */
  activity: Record<string, number>;
}

/**
 * 只对用户正在查看的候选人执行关联。
 */
export interface CastCandidate {
  /**
   * 只关联当前单集内的同名候选。
   */
  episodeId: string;
  /**
   * 当前已经发布的剧本版本。
   */
  scriptRev: number;
  /**
   * 编导提议的称呼，与用户新建的角色名可以不同。
   */
  name: string;
}

/**
 * 每次仅提交一项业务变更。新建作品可同时添加首份原稿。
 */
export type WorkspaceCommand =
  | {
      kind: 'work';
      id?: string;
      title: string;
      cover: WorkspaceCover;
      book?: WorkspaceBook;
      episode?: WorkspaceEpisode & { file?: WorkspaceFile };
    }
  | { kind: 'outline'; id: string; previous: readonly number[]; headings: readonly number[] }
  | { kind: 'confirm'; id: string; headings: readonly number[]; approved?: readonly number[] }
  | {
      kind: 'character';
      id: string;
      character: Omit<WorkspaceCharacter, 'id'> & { id?: string };
      candidate?: CastCandidate;
    }
  | { kind: 'link'; id: string; characterId: string; candidate: CastCandidate }
  | (ProductionTarget & { kind: 'review'; edit: ReviewEdit })
  | { kind: 'narrator'; id: string; voiceId: string }
  | { kind: 'source'; id: string; episodeId: string; script: string }
  | { kind: 'touch'; id: string; episodeId: string }
  | { kind: 'archive'; id: string };

/**
 * 内容建议使用当前选区内的序号，从 1 开始，不允许模型指定原文偏移。
 */
export interface ContentSuggestion {
  /** 选区内序号。 */
  index: number;
  /** 推测的风险及修改理由。 */
  reason: string;
  /** 建议配音稿。 */
  text: string;
}

/**
 * 主进程按选区读取台词，返回归属或内容建议。
 */
export type ReviewQuestion = ProductionTarget & {
  starts: number[];
  instruction: string;
  director: NonNullable<TaskStart['director']>;
};

/**
 * 只指定用户确认的模型、目录和候选批次。原文由工作区从原始导入文件重新定位。
 */
export type ManuscriptQuestion = {
  id: string;
  headings: readonly number[];
  offset: number;
  total: number;
  director: NonNullable<TaskStart['director']>;
};

/**
 * 落库后返回稳定标识及创作日。
 */
export interface WorkspaceReceipt {
  /**
   * 仅在校对事务提交后回传当前版本。
   */
  review?: WorkspacePreparation;
  /**
   * 只回传本次关联的分句，其他人工校对保留。
   */
  linked?: LineRange[];
  /**
   * 编辑后实际生效的原稿版本。
   */
  sourceRev?: number;
  /**
   * 作品标识。
   */
  id: string;
  /**
   * 生成的剧集标识，按集号排列。
   */
  episodeIds?: string[];
  /**
   * 写入的角色。
   */
  characterId?: string;
  /**
   * 产生有效编辑的本地日期。
   */
  day?: string;
}

/**
 * 仅允许打开工作区和提交指定的业务变更。
 */
export interface WorkspaceAPI {
  /**
   * 核对实际引用版本，保留不可用的原引用供创作者重选。
   */
  invalidBindings: (id: string) => Promise<{ speaker: string; voiceId: string }[]>;
  /**
   * 用户明确确认后才请求选区建议，返回空串表示无法统一判断。
   */
  suggestSpeaker: (question: ReviewQuestion) => Promise<string>;
  /** 只复核用户指定的台词，返回逐句建议。 */
  reviewContent: (question: ReviewQuestion) => Promise<ContentSuggestion[]>;
  /**
   * 只复核一批疑似杂讯，返回原候选编号，确认生成剧集前不写入。
   */
  reviewManuscript: (question: ManuscriptQuestion) => Promise<number[]>;
  /**
   * 从本地校对稿重新核对录制范围。只读，不提交生成任务。
   */
  previewProduction: (target: ProductionTarget) => Promise<ProductionPreview>;
  /**
   * 首次打开时开发版可载入展示音色。重试只读取指定作品，保留其余编辑会话。
   */
  load: (input?: WorkspaceVoice[] | { retry: string }) => Promise<WorkspaceSnapshot>;
  /**
   * 原子提交一次操作。
   */
  save: (command: WorkspaceCommand) => Promise<WorkspaceReceipt>;
}
