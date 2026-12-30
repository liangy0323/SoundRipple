import type { ChatModelSettings, ServiceProxy } from '@soundripple/shared';

/**
 * 主进程持有的加密边界，离线测试注入隔离实现。
 */
export interface SecretCodec {
  encrypt: (plain: string) => Promise<Buffer>;
  decrypt: (encrypted: Buffer) => Promise<string>;
}

/**
 * 私有的请求快照。只交给连接检测或后续受信任的任务进程。
 */
export type ChatConnection = ChatModelSettings & { apiKey: string; proxyUrl: string | null };
export type RecordingConnection = ServiceProxy & {
  engine: 'ark';
  service: 'volcengine-ark';
  accountScope: string;
  apiKey: string;
  proxyUrl: string | null;
};

/**
 * 通过静态地址校验的官方试听与头像。
 */
export interface ArkSpeakerLinks {
  profile: { name: string; age: string; gender: string; style: string };
  sampleUrl: string | null;
  avatarUrl: string | null;
}

/** 旧版本的媒体目录与作品库可能分布在两个磁盘。 */
export interface StorageSource {
  root: string;
  directory: string;
  identity: string;
  ownedMedia: boolean;
}

export interface StorageEntry {
  key: string;
  path: string;
  size: number;
  modified: number;
  directory: boolean;
}

export interface StorageTransfer {
  identity: string;
  total: number;
  rollback: () => Promise<void>;
  finish: () => Promise<void>;
  recycle: (trash: (path: string) => Promise<void>) => Promise<void>;
}
