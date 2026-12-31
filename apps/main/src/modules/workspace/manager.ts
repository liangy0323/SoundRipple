import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import type {
  ContentSuggestion,
  ManuscriptQuestion,
  ReviewQuestion,
  TaskSnapshot,
  StorageProgress,
  TaskStart,
} from '@soundripple/shared';
import { isWorkspaceCommand } from '@/infrastructure/database';
import type { ChatConnection, DirectorRunner, RecordingProvider, ReviewInput, StorageSource } from '@/types';
import type { SettingsService } from '../settings/service';
import { SettingsError } from '../settings/validation';
import { createWorkspace } from './index';
import { destination, transfer, databaseName } from './transfer';
import { checkDelivery, waveName, waveTarget } from './export-path';

/**
 * 单个入口管理工作线程生命周期。关库前排空已发请求，迁移期间禁止新的写入。
 */
export class WorkspaceManager {
  private current?: ReturnType<typeof createWorkspace>;
  private moving?: Promise<unknown>;
  private readonly cacheWrites = new Set<Promise<void>>();
  private closing?: Promise<void>;
  private cloning?: Promise<unknown>;
  private suggestion?: AbortController;
  private choosingExport = false;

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
    return createWorkspace(
      source.directory,
      this.development,
      this.notify,
      true,
      source.identity,
      false,
      this.direct,
      this.record
    );
  }

  /**
   * 只允许播放已登记的成片。路径只供本机流式协议使用，不经过窗口通信。
   */
  async playback(id: string): Promise<{ path: string; size: number }> {
    if (this.busy) throw new Error('正在切换工作区');
    const workspace = (this.current ??= this.connect());
    const file = await workspace.request('playback', id);
    if (this.busy || workspace !== this.current) throw new Error('工作区已变化');
    return file as { path: string; size: number };
  }

  /**
   * 保存窗口由主进程打开。选好位置后复核工作区和成片，取消选择不会创建导出任务。
   */
  async exportMaster(
    masterId: string,
    choose: (filename: string, withLrc: boolean) => Promise<string | null>
  ): Promise<TaskSnapshot | null> {
    if (this.choosingExport || this.busy) throw new SettingsError('正在选择位置或切换工作区，请稍后再试。');
    this.choosingExport = true;
    try {
      const source = this.source();
      if (!source) throw new SettingsError('请先打开作品库。');
      const workspace = (this.current ??= this.connect());
      const title = await workspace.request('exportTitle', masterId).catch(() => {
        throw new SettingsError('成品已变化或无法读取，请重新打开本集。');
      });
      const { withLrc } = this.settings().read();
      const selected = await choose(waveName(String(title)), withLrc);
      if (!selected) return null;
      const target = await waveTarget(selected, source);
      if (this.busy || workspace !== this.current) throw new SettingsError('工作区已变化，请重新选择成品。');
      return (await workspace.request('exportMaster', { masterId, target, withLrc }).catch(() => {
        throw new SettingsError('成品已变化或该位置正在导出，请核对后换个文件名重试。');
      })) as TaskSnapshot;
    } catch (error) {
      if (error instanceof SettingsError) throw error;
      throw new SettingsError('无法使用这个保存位置，请检查目录权限或更换位置。');
    } finally {
      this.choosingExport = false;
    }
  }

  /**
   * 仅在桌面端内部把交付记录还原为路径，窗口只能传导出编号。
   */
  async revealExport(id: string): Promise<string> {
    if (this.busy) throw new SettingsError('正在切换工作区，请稍后重试。');
    try {
      const workspace = (this.current ??= this.connect());
      const target = String(await workspace.request('revealExport', id));
      await checkDelivery(target);
      if (this.busy || workspace !== this.current) throw new Error();
      return target;
    } catch {
      throw new SettingsError('找不到已导出的文件，请检查是否已移动或删除。');
    }
  }

  // 每次派发都通过当前设置服务，回执和声音资料不会进入窗口。
  private readonly record: RecordingProvider = async (input, signal) => {
    const { createRecordingProvider } = await import('../production/provider');
    if (signal.aborted || this.closing) throw new Error('RECORDING_INTERRUPTED');
    return createRecordingProvider(this.settings())(input, signal);
  };

  // 重新从设置读取当前模型。密钥和代理仅随本块交给编导进程，绝不进入工作区队列。
  private readonly direct: DirectorRunner = async (input, scope, signal, report) => {
    const service = this.settings();
    const { runDirector } = await import('@/agent');
    const check = () => {
      if (signal.aborted || this.closing) throw new Error('DIRECTOR_INTERRUPTED');
      if (service.directorScope() !== scope) throw new Error('DIRECTOR_CHANGED');
    };
    try {
      check();
      const config = await service.chatConnection();
      check();
      const result = await runDirector(input, config, signal, report);
      check();
      return result;
    } catch (error) {
      if (error instanceof SettingsError) throw new Error('DIRECTOR_CONFIG', { cause: error });
      throw error;
    }
  };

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

  /**
   * 只读提议不持有数据库写锁。选区、目录、连接或工作区变更后丢弃旧答复。
   */
  private async askForReview<Input, Result>(
    kind: 'reviewInput' | 'contentInput' | 'manuscriptInput',
    question: ReviewQuestion | ManuscriptQuestion,
    run: (input: Input, config: ChatConnection, signal: AbortSignal) => Promise<Result>
  ): Promise<Result> {
    if (this.busy || this.suggestion) throw new SettingsError('请等待当前操作完成。');
    const service = this.settings();
    const scope = service.directorScope(question.director);
    const workspace = (this.current ??= this.connect());
    const controller = new AbortController();
    this.suggestion = controller;
    try {
      const input = (await workspace.request(kind, question)) as Input;
      const config = await service.chatConnection();
      const validate = (): void => {
        if (controller.signal.aborted || this.current !== workspace || this.busy || service.directorScope() !== scope)
          throw new SettingsError('校对环境已变化，请重新选择。');
      };
      validate();
      const result = await run(input, config, controller.signal);
      const latest = await workspace.request(kind, question);
      validate();
      if (JSON.stringify(latest) !== JSON.stringify(input)) throw new SettingsError('复核内容已变化，请重新选择。');
      return result;
    } finally {
      this.suggestion = undefined;
    }
  }

  /**
   * 先核验选区顺序，使模型的局部序号唯一对应至原文位置。
   */
  async reviewContent(question: ReviewQuestion): Promise<ContentSuggestion[]> {
    if (question.starts.some((start, i, starts) => i > 0 && start <= starts[i - 1]))
      throw new SettingsError('请按原文顺序选择台词。');
    const { runContentReview } = await import('@/agent');
    return this.askForReview<ReviewInput, ContentSuggestion[]>('contentInput', question, runContentReview);
  }

  /**
   * 返回选区的说话人建议，不直接改派。
   */
  async suggestSpeaker(question: ReviewQuestion): Promise<string> {
    const { runReview } = await import('@/agent');
    return this.askForReview<ReviewInput, string>('reviewInput', question, runReview);
  }

  /**
   * 仅返回当前单集的建议排除行号，用户确认后才更新原稿。
   */
  async reviewManuscript(question: ManuscriptQuestion): Promise<number[]> {
    const { runCleanup } = await import('@/agent');
    return this.askForReview<string[], number[]>('manuscriptInput', question, runCleanup);
  }

  async request(kind: 'load' | 'save' | 'tasks' | 'bindings' | 'production', data: unknown): Promise<unknown> {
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
    if (kind === 'bindings') return this.current.request(kind, data, undefined, this.settings().voiceScope() ?? '');
    if (kind === 'tasks') {
      const command = data as { action: string; input?: TaskStart };
      if (command.action === 'start' && command.input?.recording) {
        const service = this.settings();
        const scope = service.voiceScope();
        if (!scope) throw new SettingsError('请先配置语音服务。');
        return this.current.request(
          kind,
          data,
          undefined,
          scope,
          service.speakers().voices.map(({ id }) => id)
        );
      }
      if (command.action === 'start' && command.input?.director) {
        const scope = this.settings().directorScope(command.input.director);
        return this.current.request(kind, data, undefined, scope);
      }
    }
    // 两次核对都使用当前账号和本机音色目录，不能信任窗口缓存的可用状态。
    if (
      kind === 'production' ||
      (kind === 'save' && isWorkspaceCommand(data) && data.kind === 'review' && data.edit.action === 'confirm')
    ) {
      const service = this.settings();
      const scope = service.voiceScope() ?? '';
      const workspace = this.current;
      const result = await workspace.request(
        kind,
        data,
        undefined,
        scope,
        service.speakers().voices.map((voice) => voice.id)
      );
      if (kind === 'production' && (this.busy || workspace !== this.current || scope !== (service.voiceScope() ?? '')))
        throw new SettingsError('工作区或语音服务已变化，请重新核对。');
      return result;
    }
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
        candidate = createWorkspace(
          directory,
          this.development,
          notify,
          !!source,
          copy.identity,
          true,
          this.direct,
          this.record
        );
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
    this.suggestion?.abort();
    this.closing ??= Promise.allSettled([this.moving, this.cloning, ...this.cacheWrites]).then(async () => {
      await this.current?.close();
    });
    return this.closing;
  }
}
