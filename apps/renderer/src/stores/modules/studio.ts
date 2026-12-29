import { useStudioTasksStore } from './studio-tasks';
import { getRecentEpisodes, studioSpeakers, voiceSnapshot } from '@/utils';
import type { CreationActivity, CreationMode, Drama, DramaEpisode, EpisodeSession, StudioStage, Voice } from '@/types';

/**
 * 同一会话的作品、音色与创建入口。页面切换不丢失原稿和自定义封面。
 */
export const useStudioStore = defineStore('studio', () => {
  const jobs = useStudioTasksStore();
  const dramas = shallowRef<readonly Drama[]>([]);
  const voices = shallowRef<readonly Voice[]>([]);
  // 按 ID 解析选角，同一音色可以重复使用。克隆流程的本地演示条目不可绑定。
  const availableVoices = computed(
    () => new Map(voices.value.filter((voice) => !voice.preview).map((voice) => [voice.id, voice]))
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

  const openWork = (next: CreationMode, item?: Drama): void => {
    mode.value = next;
    editing.value = item;
    isWorkOpen.value = true;
  };

  const updateDrama = (item: Drama): void => {
    dramas.value = [item, ...dramas.value.filter((row) => row.id !== item.id)];
  };

  const startTask = (drama: Drama, episode: DramaEpisode): void => {
    jobs.start(drama, episode, getSession(drama.id, episode.id));
    updateDrama({ ...drama, latestId: episode.id, edited: '刚刚编辑' });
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

  const removeDrama = (id: string): void => {
    for (const task of jobs.tasks) {
      if (task.dramaId === id) jobs.remove(task);
    }
    sessions.delete(id);
    dramas.value = dramas.value.filter((item) => item.id !== id);
    if (editing.value?.id === id) editing.value = undefined;
  };

  return {
    dramas,
    voices,
    availableVoices,
    activity,
    recentEpisodes,
    isWorkOpen,
    mode,
    editing,
    getSession,
    stageFor,
    startTask,
    openWork,
    updateDrama,
    removeDrama,
  };
});
