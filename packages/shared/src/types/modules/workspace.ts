import type { LineRange } from './studio-tasks';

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
    preparation?: { lines: LineRange[]; stage: 'cast' | 'review' | 'produce' | 'done' };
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
  | { kind: 'confirm'; id: string; headings: readonly number[] }
  | { kind: 'character'; id: string; character: Omit<WorkspaceCharacter, 'id'> & { id?: string } }
  | { kind: 'narrator'; id: string; voiceId: string }
  | { kind: 'source'; id: string; episodeId: string; script: string }
  | { kind: 'touch'; id: string; episodeId: string }
  | { kind: 'archive'; id: string };

/**
 * 落库后返回稳定标识及创作日。
 */
export interface WorkspaceReceipt {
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
   * 首次打开时开发版可载入展示音色。重试只读取指定作品，保留其余编辑会话。
   */
  load: (input?: WorkspaceVoice[] | { retry: string }) => Promise<WorkspaceSnapshot>;
  /**
   * 原子提交一次操作。
   */
  save: (command: WorkspaceCommand) => Promise<WorkspaceReceipt>;
}
