import { useSettingsStore, useStudioStore, useStudioTasksStore } from '@/stores';
import { contentRisks, rejectedRange, requestedLines } from '@/utils';
import type { ContentReviewActions, EpisodeActions } from '@/types';
import type { Ref } from 'vue';

/** 仅点击复核或发送明确的选区指令时调用当前模型。台词、模型或页面变化后不再使用旧建议。 */
export const useContentReview = (
  id: string,
  episodeId: string,
  actions: EpisodeActions,
  collapsed: Ref<boolean>,
  locate: (start: number) => void
): ContentReviewActions => {
  const studio = useStudioStore();
  const jobs = useStudioTasksStore();
  const settings = useSettingsStore();
  const { session, task, selected, handleCommand } = actions;
  const editable = computed(
    () => studio.isDesktop && !session.reviewError && ['review', 'produce'].includes(session.stage)
  );
  const model = computed(() => (settings.isLlmReady && !settings.isMutating ? settings.activeModel : null));
  const rejected = computed(() =>
    session.stage === 'produce' && editable.value ? rejectedRange(task.value, session.lines.length) : undefined
  );
  const riskStarts = computed(() =>
    session.lines.filter((line) => contentRisks(line.text).length).map((line) => line.start)
  );
  const pending = ref('');
  const proposals: ContentReviewActions['proposals'] = shallowRef([]);
  const accepted = ref<number[]>([]);
  const discard = (): void => {
    proposals.value = [];
    accepted.value = [];
  };
  let disposed = false;
  onScopeDispose(() => {
    disposed = true;
  });
  watch([() => session.lines, () => session.stage, model, task], discard, { flush: 'sync' });
  const reply = (question: string, answer: string): void => {
    session.messages = [...session.messages, { question, answer }];
  };

  const check = async (starts: number[], question: string, fromTask = false): Promise<void> => {
    if (pending.value || !editable.value || (!fromTask && actions.busy.value !== undefined)) return;
    const current = model.value;
    if (!current) return reply(question, '请先在设置中启用可用的文本模型。');
    const lines = session.lines;
    const requested = new Set(starts);
    const rows = lines.map((line, i) => ({ line, number: i + 1 })).filter(({ line }) => requested.has(line.start));
    if (!rows.length || rows.length !== starts.length || rows.length > 100)
      return reply(question, '请勾选 1 至 100 句，或指定有效范围，例如“检查第 31–54 句的风险”。');
    const ordered = rows.map((row) => row.line.start);
    const valid = () =>
      !disposed && session.lines === lines && !task.value && editable.value && model.value === current;
    pending.value = question;
    discard();
    try {
      if (fromTask) {
        const blocked = task.value;
        if (!blocked || !rejected.value || !(await jobs.cancelForReview(blocked))) return;
      }
      if (!valid()) return;
      collapsed.value = false;
      selected.value = ordered;
      await nextTick();
      if (!valid()) return;
      locate(ordered[0]);
      const result = await studio.reviewContent(id, episodeId, ordered, {
        modelId: current.id,
        model: current.model,
        baseUrl: current.baseUrl,
      });
      if (!valid()) return;
      proposals.value = result.map((item) => {
        const { line, number } = rows[item.index - 1];
        return { ...item, number, start: line.start, before: line.text };
      });
      reply(
        question,
        result.length
          ? '有 ' + result.length + ' 句建议复核。请对照原句，勾选想采用的修改。'
          : '未定位到需要改写的句子。请结合上下文人工复核，结果不代表方舟已通过。'
      );
    } catch {
      if (valid()) reply(question, '编导复核未完成，台词未修改。请核对模型连接和用量后重试。');
    } finally {
      pending.value = '';
    }
  };
  const reviewRejected = (): void => {
    const range = rejected.value;
    if (!range || !model.value) return;
    const [first, last] = range;
    const label = first === last ? String(first) : first + '–' + last;
    void check(
      session.lines.slice(first - 1, last).map((line) => line.start),
      '第 ' + label + ' 句所在录制段未通过方舟输入审核，请逐句检查并建议润色。',
      true
    );
  };
  const reviewSelection = (): void => {
    const manual = selected.value.length > 0;
    const starts = manual ? selected.value : riskStarts.value;
    void check(starts, '请复核' + (manual ? '选中的' : '本地提示的') + starts.length + '句台词，给出合规润色建议。');
  };
  const command = (text: string): void => {
    if (
      !editable.value ||
      !/违规|高危|合规|敏感|风险|润色|未过审|审核/u.test(text) ||
      /^(改为|改派给|改成|换成)/u.test(text)
    )
      return handleCommand(text);
    const numbers = requestedLines(text, session.lines.length);
    if (!numbers && !selected.value.length)
      return reply(
        text,
        '本地提示 ' + riskStarts.value.length + ' 句疑似风险。请勾选台词或指定范围，例如“第 31–54 句违规了”。'
      );
    void check(numbers ? numbers.map((n) => session.lines[n - 1].start) : selected.value, text);
  };
  const apply = async (): Promise<void> => {
    if (!editable.value || pending.value || actions.busy.value !== undefined) return;
    const changes = proposals.value
      .filter((row) => accepted.value.includes(row.start))
      .map(({ start, text }) => ({ start, text }));
    if (changes.length && (await studio.saveReview(id, episodeId, { action: 'polish', changes }))) {
      selected.value = [];
      reply('采用 ' + changes.length + ' 处润色', '已更新配音稿，原稿保留。请重新确认后再制作。');
      locate(changes[0].start);
    }
  };
  return {
    editable,
    model,
    rejected,
    riskStarts,
    pending,
    proposals,
    accepted,
    discard,
    reviewRejected,
    reviewSelection,
    command,
    apply,
  };
};
