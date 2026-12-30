import type { StudioTask, TaskControl, TaskStart, TaskSnapshot } from '@soundripple/shared';
import { analyzeScript, studioSpeakers } from '@/utils';
import type { Drama, DramaEpisode, EpisodeSession, EpisodeTask, ScriptLine } from '@/types';

/**
 * 桌面任务由主进程管理。只有开发样例和独立预览使用窗口计时器。
 */
export const useStudioTasksStore = defineStore('studio-tasks', () => {
  const tasks = shallowRef<EpisodeTask[]>([]);
  const steps = new Map<EpisodeTask, () => void>();
  const notice = shallowRef<EpisodeTask>();
  let timer: ReturnType<typeof setInterval> | undefined;

  const api = typeof window === 'undefined' ? undefined : window.electronAPI?.tasks;
  const error = ref(false);
  let revision = -1;
  let detach: (() => void) | undefined;
  let complete: (task: StudioTask) => Promise<void>;

  const apply = (state: TaskSnapshot): void => {
    if (state.revision <= revision) return;
    const live = revision >= 0;
    revision = state.revision;
    const previous = tasks.value;
    const desktop = state.tasks.map((row) => {
      const prior = previous.find((item) => item.id === row.id);
      const finished = live && row.status === 'done' && prior && prior.status !== 'done';
      const item = prior ? Object.assign(prior, row) : shallowReactive<EpisodeTask>({ ...row });
      if (finished) {
        void complete(row)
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
  const connect = async (onComplete: (task: StudioTask) => Promise<void>): Promise<void> => {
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
    return send(api.start(input));
  };

  const control = (task: EpisodeTask, action: TaskControl['action']): void => {
    if (!api || !task.id || task.run === undefined || task.status === 'stopping') return;
    void send(api.control({ id: task.id, run: task.run, action }));
  };

  onScopeDispose(() => detach?.());

  const activeFor = (dramaId: string, episodeId: string): EpisodeTask | undefined =>
    tasks.value.find((task) => task.dramaId === dramaId && task.episodeId === episodeId && task.status !== 'done');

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

  const remove = (task: EpisodeTask): void => {
    if (task.id) return control(task, 'cancel');
    steps.delete(task);
    if (notice.value === task) notice.value = undefined;
    tasks.value = tasks.value.filter((item) => item !== task);
    schedule();
  };

  const togglePause = (task: EpisodeTask): void => {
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

  return { connect, submit, error, tasks, notice, activeFor, start, togglePause, remove, clearCompleted };
});
