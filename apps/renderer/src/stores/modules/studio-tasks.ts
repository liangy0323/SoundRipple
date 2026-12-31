import type { StudioTask, TaskControl, TaskStart, TaskSnapshot, TaskTarget } from '@soundripple/shared';
import { analyzeScript, studioSpeakers } from '@/utils';
import type { Drama, DramaEpisode, EpisodeSession, EpisodeTask, ScriptLine } from '@/types';

const EXPORT_FAILURE: Record<string, string> = {
  EXPORT_EXISTS: '已有同名文件，请换个文件名或目录。',
  EXPORT_SPACE: '磁盘空间不足，请清理空间或换个目录。',
  EXPORT_ACCESS: '无法写入此位置，请选择可写的目录。',
  EXPORT_SOURCE: '无法读取成片，请检查工作目录并重试回听。',
  EXPORT_INTERRUPTED: '上次导出中断，请先检查目标文件。',
};

const exportFailure = (reason?: string): string => EXPORT_FAILURE[reason ?? ''] ?? '导出失败，请检查保存位置后重试。';

const exportError = (error: unknown, fallback: string): string => {
  const message =
    error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '';
  return /^[\u4e00-\u9fff]/u.test(message) ? message : fallback;
};

/**
 * 桌面任务由主进程管理。只有开发样例和独立预览使用窗口计时器。
 */
export const useStudioTasksStore = defineStore('studio-tasks', () => {
  const tasks = shallowRef<EpisodeTask[]>([]);
  const steps = new Map<EpisodeTask, () => void>();
  const notice = shallowRef<EpisodeTask>();
  // 窗口内切换作品时保留用户摆放的位置，重新启动后回到右下角。
  const dock = ref({ right: 24, bottom: 24 });
  let timer: ReturnType<typeof setInterval> | undefined;

  const api = typeof window === 'undefined' ? undefined : window.electronAPI?.tasks;
  const error = ref(false);
  const exportIssue = ref('');
  const choosingExport = ref(false);
  let revision = -1;
  let detach: (() => void) | undefined;
  let complete: (task: StudioTask & TaskTarget) => Promise<void>;

  const apply = (state: TaskSnapshot): void => {
    if (state.revision <= revision) return;
    const live = revision >= 0;
    revision = state.revision;
    const previous = tasks.value;
    const byId = new Map(previous.map((task) => [task.id, task]));
    const desktop = state.tasks.map((row) => {
      const prior = byId.get(row.id);
      const changed = live && prior?.status !== row.status;
      const item = prior
        ? Object.assign(prior, row, { reason: row.reason, activity: row.activity })
        : shallowReactive<EpisodeTask>({ ...row });
      // 导出完成不回读剧本，也不改变剧集阶段。小文件可能在首次收到进度前就已交付。
      if (row.mode === 'export') {
        if (changed && row.status === 'done') notice.value = item;
        if (changed && row.status === 'failed') exportIssue.value = exportFailure(row.reason);
      } else if (changed && row.status === 'done' && (prior || row.recording?.master)) {
        void complete({ ...row, mode: row.mode })
          .then(() => {
            if (tasks.value.includes(item)) notice.value = item;
          })
          .catch(() => {
            error.value = true;
          });
      }
      return item;
    });
    tasks.value = [...desktop, ...previous.filter((item) => !item.id)];
    if (notice.value && !tasks.value.includes(notice.value)) notice.value = undefined;
  };

  // 先订阅再读取，完整快照可以直接跨过丢失的中间进度消息。
  const connect = async (onComplete: typeof complete): Promise<void> => {
    if (!api) return;
    complete = onComplete;
    detach?.();
    revision = -1;
    detach = api.onChange(apply);
    // 列表暂时不可读时仍允许打开作品，已订阅的完整快照会在队列更新时恢复。
    await send(api.list());
  };

  const send = async (request: Promise<TaskSnapshot>): Promise<boolean> => {
    try {
      apply(await request);
      return true;
    } catch {
      error.value = true;
      return false;
    }
  };

  const submit = async (input: TaskStart): Promise<boolean> => {
    if (!api) return false;
    if (!input.recording) return send(api.start(input));
    // 付费提交可能已经成功，仅重新同步，不在全局对话框提示直接重试。
    try {
      apply(await api.start(input));
      return true;
    } catch {
      await send(api.list());
      return false;
    }
  };

  const control = (task: EpisodeTask, action: TaskControl['action']): void => {
    if (!api || !task.id || task.run === undefined || task.status === 'stopping') return;
    void send(api.control({ id: task.id, run: task.run, action }));
  };

  onScopeDispose(() => detach?.());

  const activeFor = (dramaId: string, episodeId: string): EpisodeTask | undefined =>
    tasks.value.find(
      (task) =>
        task.mode !== 'export' && task.dramaId === dramaId && task.episodeId === episodeId && task.status !== 'done'
    );

  /**
   * 只给当前成片展示导出进度或错误，旧版交付记录仍可从任务中心定位。
   */
  const pendingExports = computed(() => {
    const pending = new Map<string, EpisodeTask>();
    for (const task of tasks.value) {
      if (task.delivery && task.status !== 'done') pending.set(task.delivery.masterId, task);
    }
    return pending;
  });

  const exportFor = (masterId: string): EpisodeTask | undefined => pendingExports.value.get(masterId);

  /**
   * 保存窗口由主进程持有。两个入口共用一把锁，取消选址不会生成新的任务。
   */
  const exportMaster = async (masterId: string): Promise<void> => {
    const task = exportFor(masterId);
    if (!api || choosingExport.value || (task && task.status !== 'failed')) return;
    choosingExport.value = true;
    exportIssue.value = '';
    try {
      const snapshot = await api.exportMaster(masterId);
      if (snapshot) apply(snapshot);
    } catch (error) {
      exportIssue.value = exportError(error, '未能导出，请检查成片和保存位置后重试。');
    } finally {
      choosingExport.value = false;
    }
  };

  /**
   * 仅通过已交付任务的标识定位文件，不从页面接受目录或路径。
   */
  const revealExport = async (task: EpisodeTask): Promise<void> => {
    if (!api || !task.id || task.mode !== 'export' || task.status !== 'done') return;
    exportIssue.value = '';
    try {
      await api.revealExport(task.id);
    } catch (error) {
      exportIssue.value = exportError(error, '无法打开所在目录，请检查文件是否已移动。');
    }
  };

  // 每类只运行一集。暂停让出位置，恢复时回到队尾。
  const schedule = (): void => {
    const running = new Set<EpisodeTask['mode']>();
    for (const task of tasks.value) {
      if (task.id) continue;
      if (task.status === 'running') running.add(task.mode);
    }
    for (const task of tasks.value) {
      if (task.id) continue;
      if (task.status !== 'queued' || running.has(task.mode)) continue;
      task.status = 'running';
      running.add(task.mode);
    }
    if (!running.size) {
      clearInterval(timer);
      timer = undefined;
    } else {
      timer ??= setInterval(() => {
        const current = tasks.value.filter((task) => !task.id && task.status === 'running');
        for (const task of current) steps.get(task)?.();
      }, 200);
    }
  };

  // 必须收到同轮任务已结束的回执，才能解锁台词并发出编导复核。
  const cancelForReview = async (task: EpisodeTask): Promise<boolean> => {
    if (!api || !task.id || task.run === undefined || !task.recording || !['blocked', 'failed'].includes(task.status))
      return false;
    return (
      (await send(api.control({ id: task.id, run: task.run, action: 'cancel' }))) &&
      !activeFor(task.dramaId, task.episodeId)
    );
  };

  const remove = (task: EpisodeTask): void => {
    if (task.id) return control(task, 'cancel');
    steps.delete(task);
    if (notice.value === task) notice.value = undefined;
    tasks.value = tasks.value.filter((item) => item !== task);
    schedule();
  };

  const togglePause = (task: EpisodeTask): void => {
    if (task.mode === 'export') return;
    // 继续录制必须回制作台重新核对剩余范围和费用。
    if (task.recording && task.status !== 'running' && task.status !== 'queued') return;
    if (task.id)
      return control(
        task,
        task.status === 'paused' ? 'resume' : task.status === 'failed' || task.status === 'blocked' ? 'retry' : 'pause'
      );
    if (!steps.has(task)) return;
    if (task.status === 'paused') {
      task.status = 'queued';
      tasks.value = [...tasks.value.filter((item) => item !== task), task];
    } else task.status = 'paused';
    schedule();
  };

  const clearCompleted = (): void => {
    notice.value = undefined;
    tasks.value = tasks.value.filter((task) => task.id || task.status !== 'done');
    if (api) void send(api.clearCompleted());
  };

  const start = (drama: Drama, episode: DramaEpisode, session: EpisodeSession): void => {
    if (activeFor(drama.id, episode.id)) return;
    if (session.stage !== 'source' && session.stage !== 'produce') return;
    const task = shallowReactive<EpisodeTask>({
      dramaId: drama.id,
      episodeId: episode.id,
      mode: session.stage === 'source' ? 'prepare' : 'record',
      status: 'queued',
      progress: 0,
      lineCount: 0,
    });
    tasks.value = [...tasks.value.filter((item) => item.dramaId !== drama.id || item.episodeId !== episode.id), task];

    // 仅为交互验收模拟等待。按完整段落分批处理，保留原文偏移，暂停不重算。
    const text = episode.script ?? '';
    const speakers = studioSpeakers(drama);
    const lines: ScriptLine[] = [];
    let offset = 0;
    let ticks = 0;
    const total = task.mode === 'prepare' ? 40 : 50;
    steps.set(task, () => {
      ticks++;
      task.progress = Math.floor((ticks * 100) / total);
      if (task.mode === 'prepare') {
        const target = Math.ceil((text.length * ticks) / total);
        if (target > offset) {
          let end = target;
          while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
          const chunk = analyzeScript(text.slice(offset, end), speakers, offset);
          for (const line of chunk) lines.push(line);
          offset = end;
          task.lineCount = lines.length;
        }
      }
      if (ticks < total) return;
      if (task.mode === 'prepare') {
        session.lines = lines;
        session.stage = 'cast';
      } else session.stage = 'done';
      task.status = 'done';
      steps.delete(task);
      notice.value = task;
      schedule();
    });
    schedule();
  };

  onScopeDispose(() => clearInterval(timer));

  return {
    connect,
    submit,
    error,
    tasks,
    dock,
    notice,
    activeFor,
    cancelForReview,
    start,
    togglePause,
    remove,
    clearCompleted,
    choosingExport,
    exportIssue,
    exportFailure,
    exportFor,
    exportMaster,
    revealExport,
  };
});
