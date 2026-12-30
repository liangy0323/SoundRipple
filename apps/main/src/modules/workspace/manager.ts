import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import type { TaskSnapshot, StorageProgress } from '@soundripple/shared';
import { isWorkspaceCommand } from '@/infrastructure/database';
import type { StorageSource } from '@/types';
import type { SettingsService } from '../settings/service';
import { SettingsError } from '../settings/validation';
import { createWorkspace } from './index';
import { destination, transfer, databaseName } from './transfer';

/**
 * 单个入口管理工作线程生命周期。关库前排空已发请求，迁移期间禁止新的写入。
 */
export class WorkspaceManager {
  private current?: ReturnType<typeof createWorkspace>;
  private moving?: Promise<unknown>;
  private readonly cacheWrites = new Set<Promise<void>>();
  private closing?: Promise<void>;
  private cloning?: Promise<unknown>;

  constructor(
    private readonly settings: () => SettingsService,
    private readonly legacyDirectory: string,
    private readonly development: boolean,
    private readonly notify: (snapshot: TaskSnapshot) => void
  ) {}

  source(): StorageSource | undefined {
    const service = this.settings();
    const location = service.location();
    const { workRoot: root } = service.read();
    if (location) return { ...location, root, ownedMedia: !!location.identity || root === service.defaultRoot };
    // 升级不搬动旧库。已存在的作品库优先于安装程序建议的目录。
    if (!lstatSync(join(this.legacyDirectory, databaseName), { throwIfNoEntry: false })) return;
    service.activateRoot(root, this.legacyDirectory, '');
    return { directory: this.legacyDirectory, identity: '', root, ownedMedia: root === service.defaultRoot };
  }

  private connect(): ReturnType<typeof createWorkspace> {
    const source = this.source();
    if (!source) throw new SettingsError('请先选择工作目录。');
    return createWorkspace(source.directory, this.development, this.notify, true, source.identity);
  }

  /**
   * 关闭保护直接读取主进程的在途操作，窗口重建不会丢失状态。
   */
  get cloneBusy(): boolean {
    return !!this.cloning;
  }

  /**
   * 注册或生成的回执必须写回发起时的作品库。先登记再运行，退出与迁移共用同一份状态。
   */
  async whileCloning<T>(action: () => Promise<T>): Promise<T> {
    if (this.busy || this.cloning) throw new SettingsError('正在执行存储操作，请稍后重试。');
    const running = Promise.resolve().then(action);
    this.cloning = running;
    try {
      return await running;
    } finally {
      this.cloning = undefined;
    }
  }

  async clone(data: import('@/types').CloneStorageCommand): Promise<unknown> {
    // 已受理的音色操作仍需写入回执、读取最终状态。新操作已由 whileCloning 拦截。
    if (this.busy && !this.cloning) throw new SettingsError('正在切换工作目录，请稍后重试。');
    this.current ??= this.connect();
    return this.current.request('clone', data);
  }

  async request(kind: 'load' | 'save' | 'tasks', data: unknown): Promise<unknown> {
    // 迁移确认期间旧线程仍会发出完成通知。只读查询等切换或回滚结束，写入一律不排队重放。
    if (
      kind === 'tasks' &&
      data &&
      typeof data === 'object' &&
      'action' in data &&
      (data.action === 'result' || data.action === 'list')
    ) {
      while (this.moving && !this.closing) await this.moving.catch(() => undefined);
    }
    if (this.busy) throw new SettingsError('正在切换工作目录，请稍后重试。');
    this.current ??= this.connect();
    // 选角时只接受页面给出的 ID，资料从已同步的本机目录重新解析。
    if (kind === 'save' && isWorkspaceCommand(data)) {
      const id =
        data.kind === 'character' ? data.character.voiceId : data.kind === 'narrator' ? data.voiceId : undefined;
      if (id?.startsWith('clone:')) {
        return this.current.request(kind, data, undefined, this.settings().voiceScope() ?? '');
      }
      if (id?.startsWith('ark:')) {
        const speaker = this.settings().speakers(id).voices[0];
        if (!speaker) throw new SettingsError('此音色已不在当前目录，请重新选择。');
        return this.current.request(kind, data, speaker);
      }
    }
    return this.current.request(kind, data);
  }

  /**
   * 只等待短暂的本地写盘，媒体网络下载不占用迁移锁。
   */
  async writeCache(write: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    const task = write();
    this.cacheWrites.add(task);
    try {
      await task;
    } finally {
      this.cacheWrites.delete(task);
    }
  }

  private get busy(): boolean {
    return !!this.moving || !!this.closing;
  }

  async exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (this.cloning) throw new SettingsError('音色正在处理，请完成后再操作存储。');
    if (this.busy) throw new SettingsError('正在执行存储操作，请稍后重试。');
    const running = Promise.allSettled(this.cacheWrites).then(action);
    this.moving = running;
    try {
      return await running;
    } finally {
      this.moving = undefined;
    }
  }

  async move(
    selected: string,
    fallback: boolean,
    confirm: (target: string, source: StorageSource | undefined) => Promise<boolean>,
    progress: (value: StorageProgress) => void
  ) {
    return this.exclusive(async () => {
      const service = this.settings();
      const source = this.source();
      const root = await destination(selected, source, fallback, this.development);
      if (root === source?.root || !(await confirm(root, source)) || this.closing) return null;
      progress({ stage: 'prepare', bytes: 0, total: 0 });
      await this.current?.close();
      this.current = undefined;
      let copy: Awaited<ReturnType<typeof transfer>> | undefined;
      let candidate: ReturnType<typeof createWorkspace> | undefined;
      const directory = join(root, 'workspace');
      let last: TaskSnapshot | undefined;
      const notify = (snapshot: TaskSnapshot): void => {
        if (candidate === this.current) this.notify(snapshot);
        else last = snapshot;
      };
      let saved: ReturnType<SettingsService['read']>;
      try {
        copy = await transfer(source, root, progress);
        progress({ stage: 'open', bytes: copy.total, total: copy.total });
        candidate = createWorkspace(directory, this.development, notify, !!source, copy.identity, true);
        await candidate.request('load', undefined);
        saved = service.activateRoot(root, directory, copy.identity);
      } catch (error) {
        await candidate?.close();
        await copy?.rollback().catch(() => undefined);
        if (source) {
          this.current = this.connect();
          await this.current.request('load', undefined);
        }
        throw error;
      }
      // 路径已经提交。此后的旧副本清理失败绝不能回滚已开始使用的新库。
      this.current = candidate;
      if (last) this.notify(last);
      await copy.finish().catch(() => undefined);
      return { saved, source, recycle: copy.recycle };
    });
  }

  /**
   * 正常退出先冻结新请求，再等已派发的音色操作落盘。网络超时由语音进程处理，
   * 结果未知时保留原尝试，关库过程不重新派发。多次退出共用同一个关闭操作。
   */
  close(): Promise<void> {
    this.closing ??= Promise.allSettled([this.moving, this.cloning, ...this.cacheWrites]).then(async () => {
      await this.current?.close();
    });
    return this.closing;
  }
}
