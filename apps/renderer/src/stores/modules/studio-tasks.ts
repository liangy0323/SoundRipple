import { analyzeScript, studioSpeakers } from '@/utils';
import type { Drama, DramaEpisode, EpisodeSession, EpisodeTask, ScriptLine } from '@/types';

/**
 * 演示任务只在当前窗口运行，切换路由不重启计时。每集保留最近一条记录。
 */
export const useStudioTasksStore = defineStore('studio-tasks', () => {
  const tasks = shallowRef<EpisodeTask[]>([]);
  const steps = new Map<EpisodeTask, () => void>();
  const notice = shallowRef<EpisodeTask>();
  let timer: ReturnType<typeof setInterval> | undefined;

  const activeFor = (dramaId: string, episodeId: string): EpisodeTask | undefined =>
    tasks.value.find((task) => task.dramaId === dramaId && task.episodeId === episodeId && task.status !== 'done');

  // 每类只运行一集。暂停让出位置，恢复时回到队尾。
  const schedule = (): void => {
    const running = new Set<EpisodeTask['mode']>();
    for (const task of tasks.value) {
      if (task.status === 'running') running.add(task.mode);
    }
    for (const task of tasks.value) {
      if (task.status !== 'queued' || running.has(task.mode)) continue;
      task.status = 'running';
      running.add(task.mode);
    }
    if (!running.size) {
      clearInterval(timer);
      timer = undefined;
    } else {
      timer ??= setInterval(() => {
        const current = tasks.value.filter((task) => task.status === 'running');
        for (const task of current) steps.get(task)?.();
      }, 200);
    }
  };

  const remove = (task: EpisodeTask): void => {
    steps.delete(task);
    if (notice.value === task) notice.value = undefined;
    tasks.value = tasks.value.filter((item) => item !== task);
    schedule();
  };

  const togglePause = (task: EpisodeTask): void => {
    if (!steps.has(task)) return;
    if (task.status === 'paused') {
      task.status = 'queued';
      tasks.value = [...tasks.value.filter((item) => item !== task), task];
    } else task.status = 'paused';
    schedule();
  };

  const clearCompleted = (): void => {
    notice.value = undefined;
    tasks.value = tasks.value.filter((task) => task.status !== 'done');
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

  return { tasks, notice, activeFor, start, togglePause, remove, clearCompleted };
});
