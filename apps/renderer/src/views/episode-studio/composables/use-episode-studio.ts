import { useStudioStore, useStudioTasksStore } from '@/stores';
import type { Drama, DramaEpisode, EpisodeActions, ScriptLine } from '@/types';
import { assignLines, studioSpeakers, voiceSnapshot } from '@/utils';

/**
 * 制作状态由当前集持有，录制前核对角色、可用音色及最近一次确认的映射。
 */
export const useEpisodeStudio = (props: { drama: Drama; episode: DramaEpisode }): EpisodeActions => {
  const studio = useStudioStore();
  const { availableVoices } = storeToRefs(studio);
  const session = studio.getSession(props.drama.id, props.episode.id);
  const selected = ref<number[]>([]);
  const jobs = useStudioTasksStore();
  const task = computed(() => jobs.activeFor(props.drama.id, props.episode.id));
  const busy = computed(() => task.value?.progress);
  const confirming = ref(false);
  const speakers = computed(() => studioSpeakers(props.drama));
  const issues = computed(() => session.lines.filter((line) => line.issue || !line.speaker).length);
  const missing = computed(() => {
    const used = new Set(session.lines.map((line) => line.speaker));
    used.delete('');
    const result: string[] = [];
    for (const id of used) {
      const role = speakers.value.find((item) => item.id === id);
      if (!role || !availableVoices.value.has(role.voiceId)) result.push(role?.name ?? '已移除角色');
    }
    return result;
  });

  const handleScript = (script: string): void => {
    if (session.stage !== 'source' || busy.value !== undefined) return;
    const { drama, episode } = props;
    const episodes = drama.episodes.map((row) => (row.id === episode.id ? { ...row, script } : row));
    studio.updateDrama({ ...drama, episodes, latestId: episode.id, edited: '刚刚编辑' });
  };

  const handleCancel = (): void => {
    if (task.value) jobs.remove(task.value);
  };

  const handleChange = (lines: ScriptLine[]): void => {
    if (busy.value !== undefined) return;
    session.previous = session.lines;
    session.lines = lines;
    session.voiceSnapshot = '';
    selected.value = [];
    session.stage = 'review';
  };

  const handleAssign = (starts: number[], speaker: string): void => {
    if (!starts.length || !speakers.value.some((item) => item.id === speaker)) return;
    handleChange(assignLines(session.lines, starts, speaker));
  };

  const handleUndo = (): void => {
    if (!session.previous || busy.value !== undefined) return;
    session.lines = session.previous;
    session.previous = undefined;
    session.voiceSnapshot = '';
    session.stage = 'review';
    selected.value = [];
  };

  const handleNext = (): void => {
    if (busy.value !== undefined) return;
    selected.value = [];
    if (session.stage === 'source') {
      const script = props.episode.script;
      if (!script?.trim()) return;
      studio.startTask(props.drama, props.episode);
      return;
    }
    if (missing.value.length) {
      session.stage = 'cast';
      return;
    }
    if (session.stage === 'cast' || issues.value) {
      session.stage = 'review';
      return;
    }
    if (session.stage === 'review') {
      session.voiceSnapshot = voiceSnapshot(session.lines, speakers.value);
      session.stage = 'produce';
      return;
    }
    if (session.stage === 'produce') confirming.value = true;
  };

  const handleStart = (): void => {
    if (session.stage !== 'produce' || !session.lines.length) return;
    if (issues.value || missing.value.length || session.voiceSnapshot !== voiceSnapshot(session.lines, speakers.value))
      return;
    studio.startTask(props.drama, props.episode);
  };

  /**
   * 仅执行明确的选区改派或撤销，其他输入不会伪造模型结果。
   */
  const respond = (value: string): string => {
    if (value === '演示说明')
      return '当前为本地交互预览。可检查原稿、查看角色、检查台词归属，或勾选台词后发送“改为旁白”。';
    if (session.stage === 'source') {
      if (!props.episode.script?.trim()) return '请先在左侧填写本集原稿。';
      if (value === '开始分析原稿') {
        handleNext();
        return '正在按原文顺序整理演绎稿。';
      }
      return '原稿共 ' + props.episode.script.replace(/\s/g, '').length + ' 字。确认后可开始分析原稿。';
    }
    if (value === '查看角色')
      return speakers.value
        .map((role) => role.name + ' · ' + (availableVoices.value.get(role.voiceId)?.name ?? '未选音色'))
        .join('\n');
    if (value === '撤销' && session.previous) {
      handleUndo();
      return '已撤销最近一次校对。';
    }
    if (value === '查看归属')
      return session.lines
        .filter((line) => selected.value.includes(line.start))
        .map((line) => (speakers.value.find((role) => role.id === line.speaker)?.name ?? '待确认') + ' · ' + line.text)
        .join('\n');
    if (value.includes('检查') || value.includes('核对'))
      return issues.value
        ? '有 ' + issues.value + ' 句需要确认。请在「重点核对」中对照原文。'
        : '未发现缺少说话人的台词。请按角色检查是否有错配。';
    const role = speakers.value.find((item) => item.name === value.match(/^(?:改为|改成|改派给|换成)\s*(.+)$/u)?.[1]);
    if (role) {
      const count = selected.value.length;
      if (!count) return '请先在左侧勾选需要改派的台词。';
      handleAssign(selected.value, role.id);
      return '已将 ' + count + ' 句改为「' + role.name + '」。可以撤销，请重新确认归属。';
    }
    return '本地演示支持“查看角色”“检查台词归属”和“撤销”。勾选台词后可以发送“改为旁白”或“改为角色名”。';
  };

  const handleCommand = (value: string): void => {
    if (busy.value !== undefined) return;
    const question = selected.value.length ? '引用 ' + selected.value.length + ' 句 · ' + value : value;
    session.messages = [...session.messages, { question, answer: respond(value) }];
  };

  watch(
    () => session.stage,
    () => {
      selected.value = [];
      confirming.value = false;
    }
  );

  return {
    session,
    selected,
    busy,
    task,
    confirming,
    speakers,
    issues,
    missing,
    handleScript,
    handleNext,
    handleAssign,
    handleChange,
    handleUndo,
    handleCommand,
    handleStart,
    handleCancel,
  };
};
