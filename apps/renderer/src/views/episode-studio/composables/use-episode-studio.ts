import { useStudioStore, useStudioTasksStore } from '@/stores';
import { findAuthorNote, type ReviewEdit } from '@soundripple/shared';
import type { Drama, DramaEpisode, EpisodeActions } from '@/types';
import { assignLines, splitLine, studioSpeakers, voiceSnapshot } from '@/utils';

/**
 * 制作状态由当前集持有，录制前核对角色、可用音色及最近一次确认的映射。
 */
export const useEpisodeStudio = (props: { drama: Drama; episode: DramaEpisode }): EpisodeActions => {
  const studio = useStudioStore();
  const session = studio.getSession(props.drama.id, props.episode.id);
  const selected = ref<number[]>([]);
  const jobs = useStudioTasksStore();
  const task = computed(() => jobs.activeFor(props.drama.id, props.episode.id));
  const busy = computed(() => task.value?.progress ?? (studio.submitting || studio.saving ? 0 : undefined));
  const confirming = ref(false);
  const speakers = computed(() => studioSpeakers(props.drama));
  const issues = computed(() => session.lines.filter((line) => line.issue || !line.speaker).length);
  const missing = computed(() => studio.missingCast(props.drama.id, speakers.value, session.lines));
  const canSkipAuthorNote = computed(() => {
    if (!studio.isDesktop || session.stage !== 'review' || !session.scriptRev || session.reviewError) return false;
    const last = session.lines.at(-1);
    if (!last || last.excluded?.some((item) => item.reason === 'author-note')) return false;
    const source = props.episode.script ?? '';
    const note = findAuthorNote(source);
    if (!note || last.start < note.start || last.start >= note.end) return false;
    // 旧稿的附言可能已经拆成多句，不能连带略过与正文混在一起的内容。
    const first = session.lines.findIndex((line) => line.start >= note.start);
    if (first < 1) return false;
    const body = session.lines[first - 1];
    const end = (body.excluded ?? []).reduce(
      (offset, item) => (item.start < note.start ? Math.max(offset, item.end) : offset),
      body.start + (body.originalText ?? body.text).length
    );
    return end <= note.start && !source.slice(end, note.start).trim();
  });

  const handleScript = (script: string): void => {
    if (session.stage !== 'source' || busy.value !== undefined) return;
    const { drama, episode } = props;
    studio.editScript(drama, episode, script);
  };

  const handleCancel = (): void => {
    if (task.value) jobs.remove(task.value);
  };

  // 真实作品从事务回执更新页面。内置演示沿用会话数据，不写入作品库。
  const editReview = async (edit: ReviewEdit): Promise<boolean> => {
    if (busy.value !== undefined || session.reviewError || session.stage === 'source') return false;
    if (studio.isDesktop) {
      if (!(await studio.saveReview(props.drama.id, props.episode.id, edit))) return false;
    } else {
      const lines = session.lines;
      switch (edit.action) {
        case 'delete': {
          const targets = new Set(edit.starts);
          session.lines = lines.filter((line) => !targets.has(line.start));
          session.previous = lines;
          break;
        }
        case 'assign':
          session.lines = assignLines(lines, edit.starts, edit.speaker);
          session.previous = lines;
          break;
        case 'split': {
          const original = lines.find((line) => line.start === edit.start);
          if (!original) return false;
          const parts = splitLine(original, edit.offset, edit.first, edit.second);
          if (!parts.length) return false;
          session.lines = lines.flatMap((line) => (line === original ? parts : [line]));
          session.previous = lines;
          break;
        }
        case 'undo':
          if (!session.previous) return false;
          session.lines = session.previous;
          session.previous = undefined;
          break;
      }
      session.stage = edit.action === 'confirm' ? 'produce' : 'review';
      session.voiceSnapshot = edit.action === 'confirm' ? voiceSnapshot(session.lines, speakers.value) : '';
    }
    selected.value = [];
    return true;
  };

  const handleAssign = async (starts: number[], speaker: string): Promise<boolean> => {
    if (!starts.length || !speakers.value.some((item) => item.id === speaker)) return false;
    return editReview({ action: 'assign', starts: [...starts], speaker });
  };

  const handleSplit = (start: number, offset: number, first: string, second: string): void => {
    void editReview({ action: 'split', start, offset, first, second });
  };

  const handleDelete = (starts: number[]): void => {
    const lines = session.lines;
    if (session.stage !== 'review' || !starts.length || starts.length >= lines.length) return;
    const targets = new Set(starts);
    if (lines.filter((line) => targets.has(line.start)).length !== starts.length) return;
    void editReview({ action: 'delete', starts: [...starts] });
  };

  const handleSkipAuthorNote = (): void => {
    if (canSkipAuthorNote.value) void editReview({ action: 'skipAuthorNote' });
  };

  const handleUndo = (): void => {
    if (session.previous) void editReview({ action: 'undo' });
  };

  const handleReopen = (): void => {
    void editReview({ action: 'open' });
  };

  const handleNext = async (): Promise<void> => {
    if (studio.saving || busy.value !== undefined) return;
    selected.value = [];
    if (session.stage === 'source') {
      const script = props.episode.script;
      // 桌面自建作品必须通过左侧已展示模型、费用的确认按钮提交。
      if (!script?.trim() || studio.isDesktop) return;
      void studio.startTask(props.drama, props.episode);
      return;
    }
    if (missing.value.length) {
      session.stage = 'cast';
      return;
    }
    if (session.stage === 'cast') {
      await editReview({ action: 'open' });
      return;
    }
    if (issues.value || !session.lines.length) return;
    if (session.stage === 'review') {
      await editReview({ action: 'confirm' });
      return;
    }
    if (session.stage === 'produce') confirming.value = true;
  };

  const handleStart = (): void => {
    if (studio.isDesktop || session.stage !== 'produce' || !session.lines.length) return;
    if (issues.value || missing.value.length || session.voiceSnapshot !== voiceSnapshot(session.lines, speakers.value))
      return;
    void studio.startTask(props.drama, props.episode);
  };

  /**
   * 仅执行明确的选区改派或撤销，其他输入不会伪造模型结果。
   */
  const respond = (value: string): string | Promise<string> => {
    if (session.stage === 'source') {
      if (!props.episode.script?.trim()) return '请先在左侧填写本集原稿。';
      if (value === '开始分析原稿') {
        if (studio.isDesktop) return '请核对左侧的模型和费用说明，再点「确认并分析原稿」。';
        void handleNext();
        return '正在按原文顺序整理演绎稿。';
      }
      return '原稿共 ' + props.episode.script.replace(/\s/g, '').length + ' 字。确认后可开始分析原稿。';
    }
    if (value === '查看角色')
      return speakers.value
        .map((role) => role.name + ' · ' + (studio.castVoice(props.drama.id, role)?.name ?? '未选音色'))
        .join('\n');
    if (session.stage === 'done' && !value.includes('检查') && !value.includes('核对'))
      return '要修改已完成的台词，请先点击「重新校对」。';
    if (value === '撤销' && session.previous) {
      return editReview({ action: 'undo' }).then((saved) =>
        saved ? '已撤销最近一次校对。' : '没有撤销，请检查本地校对稿。'
      );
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
      return handleAssign(selected.value, role.id).then((saved) =>
        saved
          ? '已将 ' + count + ' 句改为「' + role.name + '」。可以撤销，请重新确认归属。'
          : '改派未确认，请重新读取本集校对稿。'
      );
    }
    return '本地指令支持“查看角色”“检查台词归属”和“撤销”。勾选台词后可以发送“改为旁白”或“改为角色名”。';
  };

  const handleCommand = (value: string): void => {
    if (busy.value !== undefined) return;
    const question = selected.value.length ? '引用 ' + selected.value.length + ' 句 · ' + value : value;
    const answer = respond(value.trim());
    const append = (text: string): void => {
      session.messages = [...session.messages, { question, answer: text }];
    };
    if (typeof answer === 'string') append(answer);
    else void answer.then(append);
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
    canSkipAuthorNote,
    handleScript,
    handleNext,
    handleAssign,
    handleSplit,
    handleDelete,
    handleSkipAuthorNote,
    handleReopen,
    handleUndo,
    handleCommand,
    handleStart,
    handleCancel,
  };
};
