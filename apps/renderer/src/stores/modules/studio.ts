import { isRegistering, useVoiceRegistrations } from '@/composables';
import type {
  CastCandidate,
  LineRange,
  ManuscriptQuestion,
  ProductionMaster,
  ProductionPlan,
  ProductionPreview,
  ProductionTarget,
  ReviewEdit,
  ReviewQuestion,
  ContentSuggestion,
  WorkspacePreparation,
  StudioTask,
  TaskStart,
  TaskTarget,
  UnavailableDrama,
  WorkspaceCommand,
  WorkspaceDrama,
  WorkspaceReceipt,
} from '@soundripple/shared';
import { useStudioTasksStore } from './studio-tasks';
import { restoreDrama, dramaCommand, applyReceipt, getRecentEpisodes, studioSpeakers, voiceSnapshot } from '@/utils';
import type {
  CreationActivity,
  CreationMode,
  Drama,
  DramaCharacter,
  DramaEpisode,
  EpisodeSession,
  ScriptLine,
  StudioSpeaker,
  StudioStage,
  Voice,
} from '@/types';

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
  // 旧作品仍可解析原来的演示配音，但不混进火山目录。
  const legacyVoices = shallowRef<readonly Voice[]>([]);
  // 按 ID 解析选角，同一音色可以重复使用。未验收或凭据不匹配的克隆音色不可绑定。
  const availableVoices = computed(
    () =>
      new Map(
        [...legacyVoices.value, ...voices.value]
          .filter(
            (voice) => !voice.preview && (!voice.clone || (voice.clone.stage === 'saved' && voice.clone.available))
          )
          .map((voice) => [voice.id, voice])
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

  const masterFor = (dramaId: string, episodeId: string): ProductionMaster | undefined => {
    const session = sessions.get(dramaId)?.get(episodeId);
    return session?.stage === 'done' ? session.master : undefined;
  };

  const masterIssue = ref('');

  /**
   * 播放器读不到文件时仅回查该作品。确认成片已损坏才恢复到制作清单，暂时无法访问时保留播放器供重试。
   */
  const checkMaster = async (id: string, episodeId: string, masterId: string): Promise<void> => {
    if (!desktop || masterFor(id, episodeId)?.id !== masterId) return;
    try {
      const { dramas: items } = await desktop.workspace.load({ retry: id });
      const saved = items.find((item) => item.id === id)?.episodes.find((item) => item.id === episodeId);
      const session = sessions.get(id)?.get(episodeId);
      if (
        !session ||
        masterFor(id, episodeId)?.id !== masterId ||
        saved?.preparation?.stage !== 'produce' ||
        saved.sourceRev !== revisions.get(episodeId)
      )
        return;
      session.master = undefined;
      session.stage = 'produce';
      masterIssue.value = '成片缺失或损坏，请重新核对制作清单。可用的录音会继续沿用。';
    } catch {
      masterIssue.value = '无法核对成片，请检查工作目录后重试播放。';
    }
  };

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
  const saving = ref(false);
  const failed = ref(false);
  const dirty = shallowRef<Extract<WorkspaceCommand, { kind: 'source' }>>();
  let lastScript = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<boolean> | undefined;

  // 目录可用不代表旧角色绑定的具体版本仍有效。按作品和角色核验，换声后不继承旧版本的错误。
  const invalid = shallowReactive(new Map<string, Map<string, string>>());
  const checks = new Map<string, symbol>();

  const castVoice = (dramaId: string, role: StudioSpeaker): Voice | undefined => {
    const voice = availableVoices.value.get(role.voiceId);
    if (!voice || !desktop?.voices) return voice;
    if (invalid.get(dramaId)?.get(role.id) === role.voiceId) return;
    if (voice.source === 'system') return voice.id.startsWith('ark:') ? voice : undefined;
    return voice.clone?.stage === 'saved' && voice.clone.available ? voice : undefined;
  };

  /**
   * 仅核对本集出现的发声者。没有具体人选的疑问交给台词校对。
   */
  const missingCast = (id: string, speakers: readonly StudioSpeaker[], lines: readonly ScriptLine[]): string[] => {
    const roles = new Map(speakers.map((role) => [role.id, role]));
    const checked = new Set<string>();
    const missing = new Set<string>();
    for (const line of lines) {
      if (!line.speaker) {
        if (line.candidate && line.candidateRev) missing.add(line.candidate);
        continue;
      }
      if (checked.has(line.speaker)) continue;
      checked.add(line.speaker);
      const role = roles.get(line.speaker);
      if (!role || !castVoice(id, role)) missing.add(role?.name ?? '已移除角色');
    }
    return [...missing];
  };

  const checkBindings = async (id: string): Promise<boolean> => {
    if (!desktop?.voices) return true;
    const key = Symbol();
    checks.set(id, key);
    try {
      const rows = await desktop.workspace.invalidBindings(id);
      if (checks.get(id) !== key) return false;
      invalid.set(id, new Map(rows.map((row) => [row.speaker, row.voiceId])));
      return true;
    } catch {
      return false;
    } finally {
      if (checks.get(id) === key) checks.delete(id);
    }
  };

  const revisions = new Map<string, number>();
  const submitting = ref(false);

  const readLines = (script: string, ranges: LineRange[]): ScriptLine[] =>
    ranges.map(({ start, end, ...line }) => ({
      ...line,
      start,
      text: line.spokenText ?? script.slice(start, end),
      ...(line.spokenText ? { originalText: script.slice(start, end) } : {}),
    }));

  // 页面只采用主进程已经提交的分句和版本。原句按原稿切片，配音稿另存。
  const applyPreparation = (
    session: EpisodeSession,
    drama: Drama,
    episode: DramaEpisode,
    saved: WorkspacePreparation
  ): void => {
    const script = episode.script ?? '';
    session.lines = readLines(script, saved.lines);
    session.previous = saved.previous && readLines(script, saved.previous);
    session.scriptRev = saved.scriptRev ?? saved.lines[0]?.scriptRev ?? 0;
    session.reviewRev = saved.reviewRev ?? 0;
    session.reviewError = false;
    session.master =
      saved.stage === 'done' && saved.master?.id && saved.master.durationMs > 0 ? saved.master : undefined;
    session.stage = saved.stage === 'done' && !session.master ? 'produce' : saved.stage;
    session.voiceSnapshot =
      saved.stage === 'produce' || saved.stage === 'done' ? voiceSnapshot(session.lines, studioSpeakers(drama)) : '';
  };

  const restoreTask = async (
    task: TaskTarget & Pick<StudioTask, 'directed' | 'recording'>,
    saved?: WorkspacePreparation
  ): Promise<void> => {
    if (!desktop) return;
    const { dramaId, episodeId, sourceRev } = task;
    const drama = dramas.value.find((item) => item.id === dramaId);
    const episode = drama?.episodes.find((item) => item.id === episodeId);
    if (!drama || !episode || revisions.get(episodeId) !== sourceRev) return;
    const session = getSession(dramaId, episodeId);
    // 只接收当前已确认剧本发布的成片。旧模拟任务、重新校对或换声后的迟到通知不能推进本集状态。
    if (task.mode === 'record') {
      const master = task.recording?.master;
      if (master?.id && master.durationMs > 0 && session.stage === 'produce' && session.voiceSnapshot) {
        session.master = master;
        session.stage = 'done';
      }
      return;
    }
    // 重新分析时旧稿留在原位，只有本轮成功且没有更新的手工改动才能替换。
    if (session.result === 'reading') return;
    const previous = session.lines;
    let ranges = saved?.lines;
    if (!ranges) {
      session.result = 'reading';
      try {
        ranges = await desktop.tasks.result(task);
        session.result = undefined;
      } catch (error) {
        session.result = 'failed';
        throw error;
      }
    }
    if (
      revisions.get(episodeId) !== sourceRev ||
      dirty.value?.episodeId === episodeId ||
      session.lines !== previous ||
      (session.stage !== 'source' && !task.directed)
    )
      return;
    applyPreparation(session, drama, episode, saved ?? { lines: ranges, stage: 'cast' });
  };

  const completedTasks = () =>
    new Map(jobs.tasks.filter((row) => row.status === 'done').map((row) => [row.mode + '/' + row.episodeId, row]));

  /**
   * 同一版原稿可以反复分析。比较工作区读取前后的完成任务，只补读期间新完成的剧本与成片。
   */
  const restoreSessions = async (
    items: readonly WorkspaceDrama[],
    before: ReturnType<typeof completedTasks>
  ): Promise<void> => {
    for (const drama of items) for (const episode of drama.episodes) revisions.set(episode.id, episode.sourceRev);

    const completed = completedTasks();
    for (const drama of items) {
      const checked =
        !drama.episodes.some(({ preparation }) => preparation?.stage === 'produce') || (await checkBindings(drama.id));
      for (const { id, sourceRev, preparation } of drama.episodes) {
        const task = completed.get('prepare/' + id);
        const current = task?.dramaId === drama.id && task.sourceRev === sourceRev;
        if (!preparation && !current) continue;
        const session = getSession(drama.id, id);
        // 等待其他单集回读期间，实时推送可能已接管本集的恢复。
        if (session.result || session.stage !== 'source') continue;
        const changed =
          current && task.directed && (!preparation?.directed || task.id !== before.get('prepare/' + id)?.id);
        const saved = changed ? undefined : preparation;
        try {
          await restoreTask({ dramaId: drama.id, episodeId: id, sourceRev, mode: 'prepare' }, saved);
          // 工作区读取途中可能完成本地合成。更早的完成记录不能覆盖后续修改或缺失文件。
          if (session.master || !session.voiceSnapshot) continue;
          const recording = jobs.tasks.find(
            (row) => row.episodeId === id && row.dramaId === drama.id && row.recording?.master && row.status === 'done'
          );
          if (recording && recording.id !== before.get('record/' + id)?.id && recording.sourceRev === sourceRev)
            await restoreTask({
              dramaId: drama.id,
              episodeId: id,
              sourceRev,
              mode: 'record',
              recording: recording.recording,
            });
          if (session.master) continue;
          const restored = dramas.value.find((item) => item.id === drama.id);
          if (!checked || !restored || missingCast(drama.id, studioSpeakers(restored), session.lines).length) {
            session.voiceSnapshot = '';
            session.stage = 'cast';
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
      if (command.action === 'list' && version === cloneVersion)
        voices.value = voices.value.filter((v) => v.source === 'system');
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

  /**
   * 同步设置只替换系统页签，保留克隆音色与当前会话录音。
   */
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
      if (version !== catalogVersion) return;
      voices.value = voices.value.filter((v) => v.source === 'clone');
      catalogError.value = '本地目录读取失败，请重试。';
    }
  };

  const initialize = async (): Promise<void> => {
    if (!desktop?.workspace) throw new Error('缺少本地存储服务');
    await jobs.connect(restoreTask);
    const before = completedTasks();
    const snapshot = await desktop.workspace.load();
    dramas.value = snapshot.dramas.map(restoreDrama);
    unavailableDramas.value = snapshot.unavailable ?? [];
    if (desktop.voices) {
      legacyVoices.value = snapshot.voices.filter((voice) => !/^(ark|clone):/.test(voice.id));
      voices.value = [];
    } else {
      voices.value = snapshot.voices;
    }
    await Promise.all([refreshSpeakers(), cloneAction({ action: 'list' })]);
    activity.value = snapshot.activity;
    await restoreSessions(snapshot.dramas, before);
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
    const before = completedTasks();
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
    await restoreSessions([saved], before);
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
    if (!desktop) return;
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
    if (!desktop) {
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

  /**
   * 创建角色和认领本集同名候选一次提交。只更新命中的行，保留其他校对。
   */
  const linkCharacter = async (
    id: string,
    candidate: CastCandidate,
    role: string | DramaCharacter
  ): Promise<boolean> => {
    if (!desktop || saving.value || jobs.activeFor(id, candidate.episodeId)) return false;
    const session = sessions.get(id)?.get(candidate.episodeId);
    if (
      session?.stage !== 'cast' ||
      !session.lines.some((line) => line.candidate === candidate.name && line.candidateRev === candidate.scriptRev)
    )
      return false;
    saving.value = true;
    try {
      if (!(await flush())) return false;
      const result = await commit(
        typeof role === 'string'
          ? { kind: 'link', id, candidate, characterId: role }
          : { kind: 'character', id, candidate, character: { ...role, id: undefined } }
      );
      const drama = dramas.value.find((item) => item.id === id);
      if (!drama || !result.linked?.length) throw new Error('未能读取角色关联结果');
      let characters = drama.characters;
      if (typeof role !== 'string') {
        if (!result.characterId) throw new Error('未能读取新角色');
        characters = [...characters, { ...role, id: result.characterId }];
      }
      const links = new Map(result.linked.map((line) => [line.start, line]));
      session.lines = session.lines.map((line) => {
        const linked = links.get(line.start);
        if (!linked || line.candidate !== candidate.name || line.candidateRev !== candidate.scriptRev) return line;
        return { ...line, speaker: linked.speaker, candidate: undefined, candidateRev: undefined, issue: linked.issue };
      });
      session.previous = undefined;
      session.voiceSnapshot = '';
      publish({ ...drama, characters, edited: '刚刚编辑' });
      return true;
    } catch {
      failed.value = true;
      return false;
    } finally {
      saving.value = false;
    }
  };

  const reviewTarget = (id: string, episodeId: string, session: EpisodeSession) => ({
    id,
    episodeId,
    sourceRev: revisions.get(episodeId) ?? 0,
    scriptRev: session.scriptRev ?? 0,
    reviewRev: session.reviewRev ?? 0,
  });

  /**
   * 同一时间只接收一次编辑。写入期间沿用原稿的关闭保护和导航等待，回执不明时不自动重放。
   */
  const saveReview = async (id: string, episodeId: string, edit: ReviewEdit): Promise<boolean> => {
    const session = sessions.get(id)?.get(episodeId);
    if (
      !desktop ||
      !session ||
      session.reviewError ||
      saving.value ||
      submitting.value ||
      writing ||
      dirty.value ||
      jobs.activeFor(id, episodeId)
    )
      return false;
    saving.value = true;
    writing = (async () => {
      try {
        const receipt = await commit({ kind: 'review', ...reviewTarget(id, episodeId, session), edit });
        const current = dramas.value.find((item) => item.id === id);
        const episode = current?.episodes.find((item) => item.id === episodeId);
        if (!current || !episode || !receipt.review) throw new Error('未收到校对结果');
        applyPreparation(session, current, episode, receipt.review);
        if (receipt.day) publish({ ...current, latestId: episodeId, latestAt: Date.now(), edited: '刚刚编辑' });
        return true;
      } catch {
        session.reviewError = true;
        return false;
      } finally {
        writing = undefined;
        saving.value = false;
      }
    })();
    return writing;
  };

  /**
   * 失败后只回读本集，不自动再次改派或撤销，也不覆盖别集的编辑。
   */
  const reloadReview = async (id: string, episodeId: string): Promise<void> => {
    const session = sessions.get(id)?.get(episodeId);
    if (!desktop || !session?.reviewError || saving.value) return;
    saving.value = true;
    try {
      const { dramas: items } = await desktop.workspace.load({ retry: id });
      const episode = items.find((item) => item.id === id)?.episodes.find((item) => item.id === episodeId);
      const drama = dramas.value.find((item) => item.id === id);
      const current = drama?.episodes.find((item) => item.id === episodeId);
      if (!drama || !current || !episode?.preparation || episode.sourceRev !== revisions.get(episodeId)) return;
      const checked = await checkBindings(id);
      applyPreparation(session, drama, current, episode.preparation);
      if (
        !session.master &&
        session.voiceSnapshot &&
        (!checked || missingCast(id, studioSpeakers(drama), session.lines).length)
      ) {
        session.voiceSnapshot = '';
        session.stage = 'cast';
      }
    } catch {
      session.reviewError = true;
    } finally {
      saving.value = false;
    }
  };

  /** 先落盘手工改动，再绑定这次提取的单集版本。 */
  const reviewManuscript = async (question: Omit<ManuscriptQuestion, 'sourceRev'>): Promise<number[]> => {
    if (!desktop || saving.value || !(await flush())) throw new Error('请先保存本集原稿');
    const sourceRev = revisions.get(question.episodeId);
    if (!sourceRev) throw new Error('未找到本集原稿');
    return desktop.workspace.reviewManuscript({ ...question, sourceRev });
  };

  const reviewContent = async (
    id: string,
    episodeId: string,
    starts: number[],
    director: ReviewQuestion['director']
  ): Promise<ContentSuggestion[]> => {
    const session = sessions.get(id)?.get(episodeId);
    if (
      !desktop ||
      !session ||
      !['review', 'produce'].includes(session.stage) ||
      session.reviewError ||
      saving.value ||
      !starts.length ||
      jobs.activeFor(id, episodeId)
    )
      throw new Error('请重新选择台词');
    return desktop.workspace.reviewContent({
      ...reviewTarget(id, episodeId, session),
      starts: [...starts],
      instruction: '复核选中台词的内容风险并给出润色建议',
      director,
    });
  };

  const suggestSpeaker = async (
    id: string,
    episodeId: string,
    starts: number[],
    instruction: string,
    director: ReviewQuestion['director']
  ): Promise<string> => {
    const session = sessions.get(id)?.get(episodeId);
    if (
      !desktop ||
      !session ||
      session.stage !== 'review' ||
      session.reviewError ||
      saving.value ||
      !starts.length ||
      jobs.activeFor(id, episodeId)
    )
      throw new Error('请重新选择台词');
    return desktop.workspace.suggestSpeaker({
      ...reviewTarget(id, episodeId, session),
      starts: [...starts],
      instruction,
      director,
    });
  };

  const pendingProduction = (id: string, episodeId: string): string | undefined | false => {
    const task = jobs.activeFor(id, episodeId);
    if (!task) return;
    return task.recording && ['paused', 'failed', 'blocked'].includes(task.status) ? task.id : false;
  };

  // 一次点击只消费当前弹窗读取的方案。跨窗口、时效和实际收费范围仍由工作区在派发前核验。
  const plans = new WeakMap<ProductionPlan, ProductionTarget>();

  /**
   * 每次打开清单都重新读取已确认版本。读取期间改稿或换声时丢弃旧结果。
   */
  const previewProduction = async (id: string, episodeId: string): Promise<ProductionPreview> => {
    const session = sessions.get(id)?.get(episodeId);
    const pending = pendingProduction(id, episodeId);
    if (
      !desktop ||
      !session ||
      session.stage !== 'produce' ||
      session.reviewError ||
      !session.voiceSnapshot ||
      saving.value ||
      submitting.value ||
      pending === false
    )
      throw new Error('请先确认本集台词。');
    const target = reviewTarget(id, episodeId, session);
    const snapshot = session.voiceSnapshot;
    const result = await desktop.workspace.previewProduction(target);
    if (
      session.stage !== 'produce' ||
      (session.reviewRev ?? 0) !== target.reviewRev ||
      (session.scriptRev ?? 0) !== target.scriptRev ||
      session.voiceSnapshot !== snapshot ||
      revisions.get(episodeId) !== target.sourceRev ||
      session.reviewError ||
      saving.value ||
      submitting.value ||
      pendingProduction(id, episodeId) !== pending ||
      ('segments' in result && result.taskId !== pending)
    )
      throw new Error('台词或音色已变化，请重新核对。');
    if ('segments' in result && result.token) plans.set(result, target);
    return result;
  };

  /**
   * 新录与恢复仅能在清单里显式开始。绝不从右侧自动指令、任务中心的重试或旧台词列表提交。
   */
  const startProduction = async (plan: ProductionPlan, acceptRisk: boolean): Promise<boolean> => {
    const target = plans.get(plan);
    if (!target || !plan.token || (plan.warning && !acceptRisk) || saving.value || submitting.value) return false;
    const { id, episodeId, sourceRev, reviewRev, scriptRev } = target;
    const session = sessions.get(id)?.get(episodeId);
    const drama = dramas.value.find((row) => row.id === id);
    if (
      !drama ||
      !session ||
      session.stage !== 'produce' ||
      session.reviewError ||
      (session.reviewRev ?? 0) !== reviewRev ||
      (session.scriptRev ?? 0) !== scriptRev ||
      revisions.get(episodeId) !== sourceRev ||
      pendingProduction(id, episodeId) !== plan.taskId ||
      session.voiceSnapshot !== voiceSnapshot(session.lines, studioSpeakers(drama))
    )
      return false;
    plans.delete(plan);
    submitting.value = true;
    try {
      const accepted = await jobs.submit({
        operationId: crypto.randomUUID(),
        dramaId: id,
        episodeId,
        mode: 'record',
        sourceRev,
        recording: {
          token: plan.token,
          scriptRev,
          reviewRev,
          confirmed: true,
          ...(plan.warning && { acceptRisk: true as const }),
        },
      });
      if (accepted && dramas.value.includes(drama))
        publish({ ...drama, latestId: episodeId, latestAt: Date.now(), edited: '刚刚编辑' });
      const current = jobs.activeFor(id, episodeId);
      return accepted || (!!current?.recording && current.id !== plan.taskId);
    } finally {
      submitting.value = false;
    }
  };

  const startTask = async (drama: Drama, episode: DramaEpisode, director?: TaskStart['director']): Promise<void> => {
    if (saving.value || submitting.value || jobs.activeFor(drama.id, episode.id)) return;
    const session = getSession(drama.id, episode.id);
    if (session.result === 'reading') return;
    const recovering = session.result === 'failed';
    if (!recovering && !director && session.stage !== 'source' && session.stage !== 'produce') return;
    if (!desktop) {
      jobs.start(drama, episode, session);
    } else {
      if (!director && !recovering) return;
      submitting.value = true;
      try {
        if (!(await flush())) return;
        const target: TaskTarget = {
          mode: 'prepare',
          dramaId: drama.id,
          episodeId: episode.id,
          sourceRev: revisions.get(episode.id) ?? 1,
        };
        // 上次已完成分析但回读失败时，仅补读工作区，不重新提交计费请求。
        if (!recovering) {
          const accepted = await jobs.submit({
            operationId: crypto.randomUUID(),
            ...target,
            director,
          });
          if (!accepted) return;
        }
        // 收到提交响应前分析可能已经完成，此时不会再有完成通知。
        if (!jobs.activeFor(drama.id, episode.id)) {
          await restoreTask({ ...target, directed: true }).catch(() => {
            jobs.error = true;
          });
        }
      } finally {
        submitting.value = false;
      }
    }
    if (dramas.value.includes(drama))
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
        const missing = missingCast(drama.id, speakers, session.lines).length;
        const task = jobs.activeFor(drama.id, id);
        if (
          (session.master || task?.recording || !missing) &&
          session.voiceSnapshot === voiceSnapshot(session.lines, speakers)
        )
          continue;
        if (task?.mode === 'record' && !task.recording) jobs.remove(task);
        session.master = undefined;
        session.voiceSnapshot = '';
        session.stage = missing ? 'cast' : 'review';
      }
    }
  });

  const removeDrama = async (id: string): Promise<boolean> => {
    if (saving.value) return false;
    if (desktop) {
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
    for (const episode of dramas.value.find((item) => item.id === id)?.episodes ?? []) revisions.delete(episode.id);
    sessions.delete(id);
    invalid.delete(id);
    checks.delete(id);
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
    checkBindings,
    castVoice,
    missingCast,
    linkCharacter,
    saveReview,
    reloadReview,
    reviewContent,
    suggestSpeaker,
    reviewManuscript,
    sourceRevision: (episodeId: string): number => revisions.get(episodeId) ?? 1,
    previewProduction,
    startProduction,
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
    masterFor,
    masterIssue,
    checkMaster,
    submitting,
    startTask,
    openWork,
    initialize,
    isDesktop: !!desktop,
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
