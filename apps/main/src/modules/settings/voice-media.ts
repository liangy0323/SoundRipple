import { randomUUID } from 'node:crypto';
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Agent, ProxyAgent, request } from 'undici';
import type { WorkspaceFile } from '@soundripple/shared';
import { arkAvatarUrl, sampleUrl } from './ark-speakers';
import { cacheDirectory, previewName } from './maintenance';
import { resolveProxy, SettingsError } from './validation';
import type { SettingsService } from './service';
import type { WorkspaceManager } from '../workspace/manager';

const audioLimit = 12 * 1024 * 1024;
const avatarLimit = 2 * 1024 * 1024;
const avatarCacheLimit = 8 * 1024 * 1024;

const mediaFile = (data: Buffer, avatar: boolean): WorkspaceFile => {
  let type = '';
  if (avatar) {
    if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') type = 'image/png';
  } else if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WAVE') type = 'audio/wav';
  else if (data.toString('ascii', 0, 3) === 'ID3' || (data[0] === 255 && (data[1] & 224) === 224)) type = 'audio/mpeg';
  if (!type) throw new SettingsError('官方资源格式异常，请重新同步后重试。');
  return { type, bytes: Uint8Array.from(data).buffer };
};

const download = async (url: string, avatar: boolean, proxy: string | null): Promise<WorkspaceFile> => {
  const maxResponseSize = avatar ? avatarLimit : audioLimit;
  const dispatcher = proxy ? new ProxyAgent({ uri: proxy, maxResponseSize }) : new Agent({ maxResponseSize });
  try {
    const response = await request(url, { dispatcher, method: 'GET', signal: AbortSignal.timeout(15000) });
    if (response.statusCode !== 200) throw new SettingsError('官方资源下载失败，请检查网络或重新同步。');
    const bytes = await response.body.arrayBuffer();
    if (bytes.byteLength > maxResponseSize) throw new SettingsError('官方资源超出大小限制。');
    return mediaFile(Buffer.from(bytes), avatar);
  } finally {
    await dispatcher.destroy();
  }
};

/**
 * 资源只能由当前目录中的 ID 定位。静态 CDN 请求不附带 API Key 或 AK/SK。
 */
export class VoiceMedia {
  private readonly pending = new Map<string, Promise<WorkspaceFile>>();
  private readonly avatars = new Map<string, WorkspaceFile>();
  private avatarBytes = 0;

  constructor(
    private readonly db: DatabaseSync,
    private readonly service: SettingsService,
    private readonly workspace: WorkspaceManager
  ) {}

  async read(id: string, kind: 'avatar' | 'sample'): Promise<WorkspaceFile> {
    if (typeof id !== 'string' || !/^ark:[a-zA-Z0-9_-]{1,160}$/.test(id) || (kind !== 'sample' && kind !== 'avatar'))
      throw new SettingsError('音色标识无效。');
    const avatar = kind === 'avatar';
    const query = this.db.prepare('SELECT avatar_url,sample_url FROM ark_speaker_samples WHERE voice_id=?');
    const row = query.get(id);
    const url = avatar ? arkAvatarUrl(row?.avatar_url) : sampleUrl(row?.sample_url);
    if (!url) throw new SettingsError('该音色暂无可用的官方资源。');
    const cached = avatar && this.avatars.get(url);
    if (cached) {
      this.avatars.delete(url);
      this.avatars.set(url, cached);
      return cached;
    }
    const key = kind + ':' + url;
    const current = this.pending.get(key);
    if (current) return current;
    const next = this.load(id, url, avatar);
    this.pending.set(key, next);
    try {
      return await next;
    } finally {
      this.pending.delete(key);
    }
  }

  private async load(id: string, url: string, avatar: boolean): Promise<WorkspaceFile> {
    const { workRoot, ark, globalProxyUrl } = this.service.mediaPreferences();
    const name = previewName(id, url);
    if (!avatar) {
      try {
        const path = join(await cacheDirectory(workRoot), name);
        const info = await lstat(path);
        if (info.isFile() && info.size <= audioLimit) return mediaFile(await readFile(path), false);
      } catch {
        // 缺失或损坏的试听缓存可以重新下载。
      }
    }
    const file = await download(url, avatar, resolveProxy(ark, globalProxyUrl));
    if (avatar) {
      // 只复用最近查看的公开头像，按实际字节数淘汰，避免多次筛选重复下载。
      this.avatars.set(url, file);
      this.avatarBytes += file.bytes.byteLength;
      for (const [key, value] of this.avatars) {
        if (this.avatarBytes <= avatarCacheLimit) break;
        this.avatars.delete(key);
        this.avatarBytes -= value.bytes.byteLength;
      }
    } else {
      await this.workspace
        .writeCache(async () => {
          if (
            this.service.mediaPreferences().workRoot !== workRoot ||
            this.db.prepare('SELECT sample_url FROM ark_speaker_samples WHERE voice_id=?').get(id)?.sample_url !== url
          )
            return;
          const folder = await cacheDirectory(workRoot, true);
          const temp = join(folder, randomUUID() + '.part');
          try {
            await writeFile(temp, new Uint8Array(file.bytes), { flag: 'wx' });
            await rename(temp, join(folder, name));
          } finally {
            await unlink(temp).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }
    return file;
  }
}
