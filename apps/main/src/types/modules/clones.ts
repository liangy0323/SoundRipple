import type { CloneProfile, CloneStage, WorkspaceFile } from '@soundripple/shared';

/**
 * 一次试听的台词与回执。下载地址在主进程加密后才写入工作区。
 */
interface CloneTrial {
  /**
   * 本次生成提交的台词。
   */
  line: string;
  /**
   * 云端返回的生成编号。
   */
  receipt?: string;
  /**
   * 云端记录的计费时长。
   */
  durationMs?: number;
  /**
   * 尚未成功下载的试听地址密文。
   */
  download?: string;
}

/**
 * 工作线程和主进程之间的私有状态，禁止将文件标识、下载地址转发给页面。
 */
export interface CloneRecord extends CloneTrial {
  id: string;
  scope: string;
  filename: string;
  consentAt: number;
  profile: CloneProfile;
  stage: CloneStage;
  fileId?: string;
  /**
   * 已有试听时单独记录替换请求，成功下载并校验前不改动现有试听。
   */
  pending?: CloneTrial;
  /**
   * 完成替换时更新。首次试听和旧记录均无版本号。
   */
  trialRevision?: number;
  attempts: Array<{ at: number; id?: string; durationMs?: number }>;
}

export type CloneStorageCommand =
  | { op: 'list' }
  | { op: 'read'; id: string; kind: 'sample' | 'source' }
  | { op: 'write'; record: CloneRecord; source?: WorkspaceFile; sample?: WorkspaceFile }
  | { op: 'delete'; id: string };

/**
 * 存储线程返回的本地音色资料，当前凭据由主进程另行核对。
 */
export interface StoredClone {
  /**
   * 注册与试听记录。
   */
  record: CloneRecord;
  /**
   * 当前验收记录是否与有效的本地音色版本一致。
   */
  usable: boolean;
  /**
   * 使用此音色的作品和角色。
   */
  references: string[];
}

export type ArkCommand =
  | { action: 'register'; filename: string; sample: WorkspaceFile }
  | { action: 'find'; filename: string }
  | { action: 'check'; fileId: string; filename: string }
  | { action: 'delete'; fileId: string }
  | { action: 'generate'; fileId: string; line: string }
  | { action: 'download'; url: string };

export interface ArkReply {
  fileId?: string;
  state?: 'active' | 'processing' | 'failed';
  receipt?: string;
  durationMs?: number;
  url?: string;
  sample?: WorkspaceFile;
  error?: string;
  rejected?: boolean;
  missing?: boolean;
}
