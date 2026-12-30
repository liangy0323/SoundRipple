import type { CloneProfile, CloneStage, WorkspaceFile } from '@soundripple/shared';

/** 工作线程和主进程之间的私有状态，禁止将文件标识、下载地址转发给页面。 */
export interface CloneRecord {
  id: string;
  scope: string;
  filename: string;
  consentAt: number;
  profile: CloneProfile;
  stage: CloneStage;
  fileId?: string;
  line: string;
  receipt?: string;
  durationMs?: number;
  download?: string;
  attempts: Array<{ at: number; id?: string; durationMs?: number }>;
}

export type CloneStorageCommand =
  | { op: 'list' }
  | { op: 'read'; id: string; kind: 'sample' | 'source' }
  | { op: 'write'; record: CloneRecord; source?: WorkspaceFile; sample?: WorkspaceFile }
  | { op: 'delete'; id: string };

export interface StoredClone {
  record: CloneRecord;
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
