import { isRegistering, useVoiceRegistrations } from '@/composables';
import type {
  LineRange,
  TaskTarget,
  UnavailableDrama,
  WorkspaceCommand,
  WorkspaceDrama,
  WorkspaceReceipt,
} from '@soundripple/shared';
import { useStudioTasksStore } from './studio-tasks';
import { restoreDrama, dramaCommand, applyReceipt, getRecentEpisodes, studioSpeakers, voiceSnapshot } from '@/utils';
import type { CreationActivity, CreationMode, Drama, DramaEpisode, EpisodeSession, StudioStage, Voice } from '@/types';

/**
 * 作品、原稿、选角与创作日历在本地保存。单集任务和分析结果由主进程恢复。
 */
export const useStudioStore = defineStore('studio', () => {
  const jobs = useStudioTasksStore();
  const dramas = shallowRef<readonly Drama[]>([]);
  const unavailableDramas = shallowRef<readonly UnavailableDrama[]>([]);
  const dramaCount = computed(() => dramas.value.length + unavailableDramas.value.length);
  const voices = shallowRef<readonly Voice[]>([]);
  // 切换试听对象时沿用会话音量，避免新样音突然恢复满音量。
  const previewVolume = ref(100);
  const previewMuted = ref(false);
  // 旧作品和开发示例仍可解析原来的演示配音，但不混进火山目录。
  const legacyVoices = shallowRef<readonly Voice[]>([]);
  // 按 ID 解析选角，同一音色可以重复使用。未验收或凭据不匹配的克隆音色不可绑定。
  const availableVoices = computed(
    () =>
      new Map(
        [...legacyVoices.value, ...voices.value].filter((voice) => !voice.preview).map((voice) => [voice.id, voice])
      )
  );
  const activity = shallowRef<CreationActivity>({});
  const recentEpisodes = computed(() => getRecentEpisodes(dramas.value));
  const isWorkOpen = ref(false);
  const mode = ref<CreationMode>('new');
  const editing = shallowRef<Drama>();

  // 会话只在当前桌面窗口内保留，按作品与单集分别索引。
  const sessions = shallowReactive(new Map<string, Map<string, EpisodeSession>>());

  // 长篇列表只读取已有会话，不为每一章创建空的演绎稿。
  const stageFor = (dramaId: string, episodeId: string): StudioStage =>
    sessions.get(dramaId)?.get(episodeId)?.stage ?? 'source';

  const getSession = (dramaId: string, episodeId: string): EpisodeSession => {
    const episodes = sessions.get(dramaId) ?? shallowReactive(new Map<string, EpisodeSession>());
    const existing = episodes.get(episodeId);
    if (existing) return existing;
    const session = shallowReactive<EpisodeSession>({ stage: 'source', lines: [], voiceSnapshot: '', messages: [] });
    episodes.set(episodeId, session);
    sessions.set(dramaId, episodes);
    return session;
  };

  const openWork = (...[next, item]: ['new', Drama?] | [Exclude<CreationMode, 'new'>, Drama]): void => {
    mode.value = next;
    editing.value = item;
    isWorkOpen.value = true;
  };

  const desktop = typeof window === 'undefined' ? undefined : window.electronAPI;
  const samples = new Set<string>();
  const saving = ref(false);
  const failed = ref(false);
  const dirty = shallowRef<Extract<WorkspaceCommand, { kind: 'source' }>>();
  let lastScript = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<boolean> | undefined;

  const isLocal = (id: string): boolean => !!desktop && !samples.has(id);

  const revisions = new Map<string, number>();
  const submitting = ref(false);
  const restoreTask = async (task: TaskTarget, saved?: LineRange[]): Promise<void> => {
    if (!desktop) return;
    const { dramaId, episodeId, sourceRev } = task;
    const drama = dramas.value.find((item) => item.id === dramaId);
    const episode = drama?.episodes.find((item) => item.id === episodeId);
    if (!episode || revisions.get(episodeId) !== sourceRev) return;
    const session = getSession(dramaId, episodeId);
    if (task.mode === 'record') {
      if (session.stage === 'produce') session.stage = 'done';
      return;
    }
    const ranges = saved ?? (await desktop.tasks.result(task));
    if (revisions.get(episodeId) !== sourceRev || dirty.value?.episodeId === episodeId || session.stage !== 'source')
      return;
    session.lines = ranges.map(({ start, end, ...line }) => ({
      ...line,
      start,
      text: episode.script!.slice(start, end),
    }));
    session.stage = 'cast';
  };

  /**
   * 工作区快照与任务列表分两次读取。只补取两次读取之间完成的同版分析，
   * 旧版完成记录仅用于历史展示，单集恢复失败不影响其他作品。
   */
  const restoreSessions = async (items: readonly WorkspaceDrama[]): Promise<void> => {
    for (const drama of items) for (const episode of drama.episodes) revisions.set(episode.id, episode.sourceRev);

    const completed = new Map(
      jobs.tasks.filter((row) => row.status === 'done' && row.mode === 'prepare').map((row) => [row.episodeId, row])
    );
    for (const drama of items) {
      for (const { id, sourceRev, preparation } of drama.episodes) {
        const task = completed.get(id);
        if (!preparation && (task?.dramaId !== drama.id || task.sourceRev !== sourceRev)) continue;
        try {
          await restoreTask({ dramaId: drama.id, episodeId: id, sourceRev, mode: 'prepare' }, preparation?.lines);
          if (!preparation || preparation.stage === 'cast') continue;
          const session = getSession(drama.id, id);
          session.stage = preparation.stage;
          if (session.stage !== 'review') {
            const current = dramas.value.find((item) => item.id === drama.id)!;
            session.voiceSnapshot = voiceSnapshot(session.lines, studioSpeakers(current));
          }
        } catch {
          jobs.error = true;
        }
      }
    }
  };

  const needsProfile = ref(false);
  const cloneError = ref('');
  let cloneVersion = 0;

  const requestClone = async (
    command: import('@soundripple/shared').CloneCommand
  ): Promise<import('@soundripple/shared').CloneResult> => {
    if (!desktop?.voices?.clone) return { items: [], error: '请在桌面应用中使用音色克隆。' };
    const automatic = command.action === 'check' && command.automatic;
    const version = ++cloneVersion;
    try {
      const result = await desktop.voices.clone(command);
      if (version === cloneVersion || command.action !== 'list') {
        cloneVersion++;
        const clones = result.items.map(
          (item): Voice => ({
            ...item,
            source: 'clone',
            clone: item,
            preview: !item.available,
            hasSample: item.stage === 'saved',
          })
        );
        voices.value = [...voices.value.filter((v) => v.source === 'system'), ...clones];
        if (!automatic) {
          const pending = result.items.some((item) => item.id === result.id && isRegistering(item));
          cloneError.value = pending ? '' : (result.error ?? '');
        }
      }
      return result;
    } catch {
      // 保存的 IPC 回执可能丢失。只读回查，不重放保存、注册或生成。
      if (command.action === 'accept') {
        const snapshot = await requestClone({ action: 'list' });
        const item = snapshot.items.find((voice) => voice.id === command.id);
        if (item?.stage === 'saved' && item.line === command.line && item.trialRevision === command.trialRevision)
          return { ...snapshot, id: item.id };
        const error =
          item?.stage === 'trial' || (item?.pendingLine && (item.stage === 'download' || item.stage === 'generating'))
            ? '音色尚未保存，试听已保留。请返回音色库重新打开该音色，无需重新生成。'
            : '无法确认是否已保存，请返回音色库查看。';
        return { ...snapshot, error };
      }
      const error = '无法读取克隆音色，请检查本地工作目录。';
      if (!automatic) cloneError.value = error;
      return { items: [], error };
    }
  };

  const { cloneAction, registrationIssues } = useVoiceRegistrations(voices, requestClone);

  const catalogError = ref('');
  let catalogVersion = 0;

  /** 同步设置只替换系统页签，保留克隆音色与当前会话录音。 */
  const refreshSpeakers = async (): Promise<void> => {
    if (!desktop?.voices) return;
    const version = ++catalogVersion;
    try {
      const result = await desktop.voices.list();
      if (version !== catalogVersion) return;
      const system = result.voices.map((voice) => ({ ...voice, avatar: voice.hasAvatar ? voice.id : undefined }));
      voices.value = [...system, ...voices.value.filter((voice) => voice.source === 'clone')];
      needsProfile.value = result.needsProfile;
      catalogError.value = '';
    } catch {
      if (version === catalogVersion) catalogError.value = '本地目录读取失败，请重试。';
    }
  };

  const initialize = async (
    examples: readonly Drama[],
    catalog: readonly Voice[],
    calendar: CreationActivity
  ): Promise<void> => {
    const localCatalog = desktop?.voices ? [] : catalog;
    const snapshot = await desktop?.workspace.load(
      localCatalog.map(({ id, name, source, age, gender, style }) => ({ id, name, source, age, gender, style }))
    );
    for (const item of examples) samples.add(item.id);
    dramas.value = [...(snapshot?.dramas.map(restoreDrama) ?? []), ...examples];
    unavailableDramas.value = snapshot?.unavailable ?? [];
    if (desktop?.voices) {
      legacyVoices.value = [...(snapshot?.voices ?? []), ...catalog].filter((voice) => !/^(ark|clone):/.test(voice.id));
      voices.value = [];
    } else {
      voices.value = snapshot
        ? snapshot.voices.map((voice) => ({ ...voice, avatar: catalog.find((item) => item.id === voice.id)?.avatar }))
        : catalog;
    }
    await Promise.all([refreshSpeakers(), cloneAction({ action: 'list' })]);
    activity.value = { ...calendar, ...snapshot?.activity };
    if (snapshot) {
      await jobs.connect(restoreTask);
      await restoreSessions(snapshot.dramas);
    }
  };

  const publish = (item: Drama): void => {
    dramas.value = [item, ...dramas.value.filter((row) => row.id !== item.id)];
  };

  /**
   * 仅替换仍处于本次故障状态的作品，保留其他作品的未保存原稿和制作进度。
   */
  const retryDrama = async (id: string): Promise<boolean> => {
    const current = unavailableDramas.value.find((item) => item.id === id);
    if (!desktop || !current) return false;
    const snapshot = await desktop.workspace.load({ retry: id });
    if (!unavailableDramas.value.includes(current)) return false;
    const saved = snapshot.dramas.find((item) => item.id === id);
    if (!saved) {
      const issue = snapshot.unavailable?.find((item) => item.id === id);
      if (!issue) throw new Error('无法重新读取作品');
      unavailableDramas.value = unavailableDramas.value.map((item) => (item === current ? issue : item));
      return false;
    }
    publish(restoreDrama(saved));
    unavailableDramas.value = unavailableDramas.value.filter((item) => item !== current);
    await restoreSessions([saved]);
    return true;
  };

  const commit = async (command: WorkspaceCommand): Promise<WorkspaceReceipt> => {
    const result = await desktop!.workspace.save(command);
    if (command.kind === 'source' && result.sourceRev) revisions.set(command.episodeId, result.sourceRev);
    for (const id of result.episodeIds ?? []) revisions.set(id, 1);
    if (result.day) activity.value = { ...activity.value, [result.day]: (activity.value[result.day] ?? 0) + 1 };
    return result;
  };

  // 原稿输入即时回显，停笔后合并写入。保存期间继续输入时只清除已提交的那一版。
  const flush = async (): Promise<boolean> => {
    clearTimeout(timer);
    if (writing) return writing;
    if (!dirty.value) return true;
    writing = (async () => {
      try {
        while (dirty.value) {
          const current = dirty.value;
          await commit(current);
          lastScript = current.script;
          if (dirty.value === current) dirty.value = undefined;
        }
        return true;
      } catch {
        failed.value = true;
        return false;
      } finally {
        writing = undefined;
      }
    })();
    return writing;
  };

  const editScript = (drama: Drama, episode: DramaEpisode, script: string): void => {
    const episodes = drama.episodes.map((row) => (row.id === episode.id ? { ...row, script } : row));
    publish({ ...drama, episodes, latestId: episode.id, latestAt: Date.now(), edited: '刚刚编辑' });
    if (!isLocal(drama.id)) return;
    if (!dirty.value) lastScript = episode.script ?? '';
    dirty.value = { kind: 'source', id: drama.id, episodeId: episode.id, script };
    clearTimeout(timer);
    if (script.trim()) timer = setTimeout(() => void flush(), 450);
  };

  const restoreScript = (): void => {
    const change = dirty.value;
    const drama = dramas.value.find((row) => row.id === change?.id);
    if (!change || !drama || writing) return;
    clearTimeout(timer);
    const episodes = drama.episodes.map((row) => (row.id === change.episodeId ? { ...row, script: lastScript } : row));
    publish({ ...drama, episodes });
    dirty.value = undefined;
    failed.value = false;
  };

  // 保存完成前不关闭原生窗口。导航离开编辑页时同样先提交当前原稿。
  if (desktop) {
    watch(
      () => !!dirty.value || saving.value || submitting.value,
      (busy) => {
        void desktop.window.setCloseGuard(busy ? 'busy' : 'none');
      },
      { flush: 'sync', immediate: true }
    );
    const unsubscribe = desktop.window.onCloseRequested(async () => {
      if (saving.value || submitting.value) {
        await new Promise<void>((resolve) => {
          const stop = watch(
            () => saving.value || submitting.value,
            (busy) => {
              if (!busy) {
                stop();
                resolve();
              }
            }
          );
        });
      }
      if (!failed.value && (await flush())) await desktop.window.confirmClose();
    });
    onScopeDispose(unsubscribe);
  }

  const updateDrama = async (item: Drama, file?: File): Promise<Drama | undefined> => {
    if (saving.value) return;
    if (!isLocal(item.id)) {
      publish(item);
      return item;
    }
    saving.value = true;
    try {
      if (!(await flush())) return;
      const before = dramas.value.find((row) => row.id === item.id);
      const command = await dramaCommand(item, before, file);
      const saved = applyReceipt(item, await commit(command), before);
      publish(saved);
      return saved;
    } catch {
      failed.value = true;
    } finally {
      saving.value = false;
    }
  };

  const startTask = async (drama: Drama, episode: DramaEpisode): Promise<void> => {
    if (submitting.value || jobs.activeFor(drama.id, episode.id)) return;
    const session = getSession(drama.id, episode.id);
    if (session.stage !== 'source' && session.stage !== 'produce') return;
    if (!isLocal(drama.id)) {
      jobs.start(drama, episode, session);
    } else {
      submitting.value = true;
      try {
        if (!(await flush())) return;
        const mode = session.stage === 'source' ? 'prepare' : 'record';
        const target: TaskTarget = {
          mode,
          dramaId: drama.id,
          episodeId: episode.id,
          sourceRev: revisions.get(episode.id) ?? 1,
        };
        const accepted = await jobs.submit({
          operationId: crypto.randomUUID(),
          ...target,
          lines:
            mode === 'record'
              ? session.lines.map(({ start, text, speaker }) => ({ start, end: start + text.length, speaker }))
              : undefined,
        });
        if (!accepted) return;
        // 同版分析已落库时主进程会去重，重试读取无需依靠新的完成通知。
        if (mode === 'prepare' && !jobs.activeFor(drama.id, episode.id)) {
          await restoreTask(target).catch(() => {
            jobs.error = true;
          });
        }
      } finally {
        submitting.value = false;
      }
    }
    publish({ ...drama, latestId: episode.id, latestAt: Date.now(), edited: '刚刚编辑' });
  };

  // 制作台离开后也要检测换声，避免后台任务用过期的选角完成。
  watch([dramas, availableVoices], ([items, available], [previous, oldVoices]) => {
    const before = new Map(previous.map((item) => [item.id, item]));
    for (const drama of items) {
      const prior = before.get(drama.id);
      if (
        available === oldVoices &&
        prior?.characters === drama.characters &&
        prior.narratorVoiceId === drama.narratorVoiceId
      )
        continue;
      const episodes = sessions.get(drama.id);
      if (!episodes) continue;
      const speakers = studioSpeakers(drama);
      for (const [id, session] of episodes) {
        if (!session.voiceSnapshot) continue;
        const missing = session.lines.some(
          (line) => !speakers.some((role) => role.id === line.speaker && available.has(role.voiceId))
        );
        if (!missing && session.voiceSnapshot === voiceSnapshot(session.lines, speakers)) continue;
        const task = jobs.activeFor(drama.id, id);
        if (task) jobs.remove(task);
        session.voiceSnapshot = '';
        session.stage = missing ? 'cast' : 'review';
      }
    }
  });

  const removeDrama = async (id: string): Promise<boolean> => {
    if (saving.value) return false;
    if (isLocal(id)) {
      saving.value = true;
      try {
        if (!(await flush())) return false;
        await commit({ kind: 'archive', id });
      } catch {
        failed.value = true;
        return false;
      } finally {
        saving.value = false;
      }
    }
    for (const task of jobs.tasks) {
      if (!task.id && task.dramaId === id) jobs.remove(task);
    }
    sessions.delete(id);
    dramas.value = dramas.value.filter((item) => item.id !== id);
    if (editing.value?.id === id) editing.value = undefined;
    return true;
  };

  return {
    dramas,
    unavailableDramas,
    dramaCount,
    retryDrama,
    voices,
    previewVolume,
    previewMuted,
    availableVoices,
    needsProfile,
    catalogError,
    refreshSpeakers,
    cloneAction,
    registrationIssues,
    cloneError,
    activity,
    recentEpisodes,
    isWorkOpen,
    mode,
    editing,
    getSession,
    stageFor,
    submitting,
    startTask,
    openWork,
    initialize,
    isLocal,
    editScript,
    restoreScript,
    flush,
    saving,
    failed,
    dirty,
    updateDrama,
    removeDrama,
  };
});
