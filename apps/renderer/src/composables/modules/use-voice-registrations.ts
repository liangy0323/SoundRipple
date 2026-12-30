import type { CloneCommand, CloneResult, CloneSummary } from '@soundripple/shared';
import type { ShallowRef } from 'vue';
import type { Voice } from '@/types';

export const isRegistering = (item: CloneSummary): boolean =>
  item.sameAccount && (item.stage === 'registering' || item.stage === 'processing');

/**
 * 跟随工作区恢复注册。主进程一次只处理一项音色操作，自动查询让位给用户操作。
 * macOS 重建窗口时，上个窗口提交的试听可能还在执行，只读本机状态直到操作结束。
 */
export const useVoiceRegistrations = (
  voices: ShallowRef<readonly Voice[]>,
  request: (command: CloneCommand) => Promise<CloneResult>
): {
  cloneAction: (command: CloneCommand) => Promise<CloneResult>;
  registrationIssues: Map<string, string>;
} => {
  const registrationIssues = reactive(new Map<string, string>());
  const queue = new Map<string, { busy: boolean; attempts: number; failures: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking: Promise<CloneResult> | undefined;
  let foreground = 0;
  let disposed = false;

  const schedule = (): void => {
    if (disposed || timer || checking || foreground) return;
    const next = queue.values().next().value;
    if (!next) return;
    const delay = next.attempts < 5 ? 2500 : next.attempts < 12 ? 5000 : 15000;
    timer = setTimeout(poll, delay);
  };

  const poll = async (): Promise<void> => {
    timer = undefined;
    const next = queue.entries().next().value;
    if (!next || foreground || disposed) return;
    const [id, job] = next;
    queue.delete(id);
    queue.set(id, job);
    job.attempts++;
    checking = request(job.busy ? { action: 'list' } : { action: 'check', id, automatic: true });
    try {
      const { error } = await checking;
      if (disposed || queue.get(id) !== job) return;
      job.failures = error ? job.failures + 1 : 0;
      if (error && job.failures >= 3) {
        queue.delete(id);
        registrationIssues.set(id, error);
      }
    } finally {
      checking = undefined;
      schedule();
    }
  };

  watch(
    voices,
    (items) => {
      const pending = new Set<string>();
      for (const { clone } of items) {
        if (!clone || (!clone.busy && !isRegistering(clone))) continue;
        pending.add(clone.id);
        if (registrationIssues.has(clone.id)) continue;
        const job = queue.get(clone.id);
        if (job) job.busy = clone.busy;
        else queue.set(clone.id, { busy: clone.busy, attempts: 0, failures: 0 });
      }
      for (const id of queue.keys()) if (!pending.has(id)) queue.delete(id);
      for (const id of registrationIssues.keys()) if (!pending.has(id)) registrationIssues.delete(id);
      if (!queue.size) {
        clearTimeout(timer);
        timer = undefined;
      }
      schedule();
    },
    { immediate: true, flush: 'sync' }
  );

  const cloneAction = async (command: CloneCommand): Promise<CloneResult> => {
    if (command.action === 'list') return request(command);
    foreground++;
    try {
      if (checking) await checking;
      if (command.action === 'check') registrationIssues.delete(command.id);
      const result = await request(command);
      if (command.action === 'check' && result.error && !result.items.length && !queue.has(command.id))
        registrationIssues.set(command.id, result.error);
      return result;
    } finally {
      foreground--;
      schedule();
    }
  };

  onScopeDispose(() => {
    disposed = true;
    clearTimeout(timer);
  });

  return { cloneAction, registrationIssues };
};
