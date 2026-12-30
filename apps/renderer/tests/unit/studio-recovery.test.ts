import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia, disposePinia } from 'pinia';
import { effectScope, h, nextTick, ref, type SetupContext } from 'vue';
import type {
  LineRange,
  ProductionPlan,
  ProductionPreview,
  StudioTask,
  TaskSnapshot,
  WorkspaceDrama,
  WorkspaceReceipt,
} from '@soundripple/shared';
import { useContentReview } from '@/views/episode-studio/composables/use-content-review';
import { useSettingsStore, useStudioStore, useStudioTasksStore } from '@/stores';
import { studioSpeakers } from '@/utils';
import { useEpisodeStudio } from '@/views/episode-studio/composables/use-episode-studio';
import ProductionPreviewDialog from '@/views/episode-studio/components/production-preview/index.vue';
import { renderer, TestElement } from './voice-test-renderer';

// 只替代原生窗口，其余按钮、勾选与费用说明都来自实际组件。
rs.mock('@/components/base/base-dialog/index.vue', () => ({
  default: (_props: unknown, { slots }: SetupContext) =>
    h('dialog', [...(slots.default?.() ?? []), ...(slots.footer?.() ?? [])]),
}));

const lines: LineRange[] = [{ start: 0, end: 3, speaker: '@narrator' }];
const pinia = () => {
  const instance = createPinia();
  return {
    instance,
    studio: useStudioStore(instance),
    jobs: useStudioTasksStore(instance),
    dispose: () => disposePinia(instance),
  };
};

const setup = (sourceRev: number, target: Partial<StudioTask> = {}, voices?: object) => {
  const work: WorkspaceDrama = {
    id: 'book',
    dramaTitle: '作品',
    cover: 'door',
    editedAt: Date.now(),
    characters: [],
    episodes: [{ id: 'e1', script: '第一集', title: '开篇', sourceRev: 2 }],
  };
  const other: WorkspaceDrama = {
    ...work,
    id: 'other',
    episodes: [{ ...work.episodes[0], id: 'e2', preparation: { lines, stage: 'review' } }],
  };
  const task: StudioTask = {
    id: 't',
    episodeId: 'e1',
    dramaId: 'book',
    status: 'done',
    mode: 'prepare',
    sourceRev,
    run: 1,
    progress: 100,
    lineCount: 1,
    ...target,
  };
  const state = { revision: 4, tasks: [task] };
  let publish: (snapshot: TaskSnapshot) => void;
  const tasks = {
    list: rs.fn(async () => state),
    start: rs.fn(async () => state),
    exportMaster: rs.fn(async (_id: string): Promise<TaskSnapshot | null> => null),
    revealExport: rs.fn(async (_id: string): Promise<void> => undefined),
    control: rs.fn(async () => state),
    clearCompleted: rs.fn(async () => ({ revision: 99, tasks: [] })),
    result: rs.fn(async () => lines),
    onChange: (listener: (snapshot: TaskSnapshot) => void) => {
      publish = listener;
      return rs.fn();
    },
  };
  const workspace = {
    reviewContent: rs.fn(async () => [{ index: 1, reason: '建议复核', text: '开场白' }]),
    previewProduction: rs.fn(
      async (): Promise<ProductionPreview> => ({
        lines: [{ text: '第一集', speaker: '@narrator' }],
        cast: [{ id: '@narrator', name: '旁白', voiceId: 'ark:river', voiceName: '江川', source: 'system' }],
        segments: [{ start: 0, end: 1, slots: { '@narrator': 1 }, action: 'record' }],
        pricePerMinute: 1,
      })
    ),
    load: rs.fn(async () => ({ dramas: [work, other], voices: [], activity: {} })),
    save: rs.fn(async (): Promise<WorkspaceReceipt> => ({ id: work.id })),
    invalidBindings: rs.fn(async (): Promise<{ speaker: string; voiceId: string }[]> => []),
  };
  rs.stubGlobal('window', {
    electronAPI: {
      window: { setCloseGuard: rs.fn(), onCloseRequested: () => rs.fn() },
      workspace,
      voices,
      tasks,
    },
  });
  return { ...pinia(), tasks, task, work, workspace, publish: (snapshot: TaskSnapshot) => publish(snapshot) };
};

afterEach(() => {
  rs.unstubAllGlobals();
});

const voice = { id: 'ark:river', name: '江川', source: 'system', age: '青年', gender: '男', style: '' };
const catalog = { list: async () => ({ voices: [voice] }), clone: async () => ({ items: [] }) };

const master = { id: '10609d13-2399-4ad9-922c-359a97df2dcb', durationMs: 13500 };
const recording = { completed: 0, total: 1, durationMs: 0, phase: 'recording' as const };

it('导出仅提交成片标识，选址取消、重复点击、过期通知、清理历史均不影响回听', async () => {
  const { studio, jobs, task, tasks, work, publish, dispose } = setup(2, {
    mode: 'record',
    recording: { ...recording, master },
  });
  work.episodes[0].preparation = { stage: 'done', lines, master };
  await studio.initialize();
  await Promise.all([jobs.exportMaster(master.id), jobs.exportMaster(master.id)]);
  expect(tasks.exportMaster).toHaveBeenCalledTimes(1);
  expect(tasks.exportMaster).toHaveBeenCalledWith(master.id);
  expect(jobs.choosingExport).toBe(false);
  expect(jobs.exportIssue).toBe('');
  expect(jobs.exportFor(master.id)).toBeUndefined();
  const output: StudioTask = {
    ...task,
    run: 0,
    id: 'out',
    mode: 'export',
    status: 'queued',
    recording: undefined,
    delivery: { masterId: master.id, filename: '开篇.wav' },
  };
  tasks.exportMaster.mockResolvedValueOnce({ revision: 5, tasks: [task, output] });
  await jobs.exportMaster(master.id);
  await jobs.exportMaster(master.id);
  expect(tasks.exportMaster).toHaveBeenCalledTimes(2);
  expect(jobs.exportFor(master.id)?.status).toBe('queued');
  expect(jobs.activeFor('book', 'e1')).toBeUndefined();
  jobs.togglePause(output);
  expect(tasks.control).not.toHaveBeenCalled();
  publish({ revision: 7, tasks: [task, { ...output, status: 'done' }] });
  publish({ revision: 6, tasks: [task, { ...output, status: 'running' }] });
  expect(jobs.notice?.id).toBe('out');
  await jobs.revealExport(jobs.notice!);
  expect(tasks.revealExport).toHaveBeenCalledWith('out');
  jobs.clearCompleted();
  await nextTick();
  expect(jobs.tasks).toHaveLength(0);
  expect(studio.masterFor('book', 'e1')).toEqual(master);
  expect(tasks.start).not.toHaveBeenCalled();
  expect(tasks.result).not.toHaveBeenCalled();
  dispose();
});

it('保存失败只重选位置，取消仅操作导出任务，成片失效后的迟到通知不能推进阶段', async () => {
  const { studio, jobs, task, tasks, work, publish, dispose } = setup(2, {
    mode: 'export',
    run: 0,
    status: 'running',
    delivery: { masterId: master.id, filename: '开篇.wav' },
  });
  work.episodes[0].preparation = { stage: 'done', lines, master };
  await studio.initialize();
  expect(jobs.activeFor('book', 'e1')).toBeUndefined();
  jobs.remove(task);
  expect(tasks.control).toHaveBeenCalledWith({ id: task.id, run: task.run, action: 'cancel' });
  publish({ revision: 5, tasks: [{ ...task, status: 'failed', reason: 'EXPORT_EXISTS' }] });
  expect(jobs.exportIssue).toContain('同名文件');
  tasks.exportMaster.mockRejectedValueOnce(new Error("Error invoking remote method 'save': Error: 保存目录不可写。"));
  await jobs.exportMaster(master.id);
  expect(jobs.exportIssue).toBe('保存目录不可写。');
  expect(jobs.choosingExport).toBe(false);
  const next = { ...task, id: 'again' };
  tasks.exportMaster.mockResolvedValueOnce({ revision: 6, tasks: [next] });
  await jobs.exportMaster(master.id);
  expect(jobs.exportIssue).toBe('');
  const session = studio.getSession('book', 'e1');
  session.stage = 'review';
  session.master = undefined;
  publish({ revision: 7, tasks: [{ ...next, status: 'done' }] });
  await nextTick();
  expect(studio.stageFor('book', 'e1')).toBe('review');
  expect(studio.masterFor('book', 'e1')).toBeUndefined();
  expect(tasks.result).not.toHaveBeenCalled();
  expect(tasks.start).not.toHaveBeenCalled();
  dispose();
});

const setupProduction = async (target: Partial<StudioTask> = { directed: true }) => {
  const context = setup(2, target, catalog);
  const { work, studio, workspace } = context;
  work.narratorVoiceId = voice.id;
  work.episodes[0].preparation = { stage: 'produce', scriptRev: 3, reviewRev: 5, directed: true, lines };
  await studio.initialize();
  const preview = async (changes: Partial<ProductionPlan> = {}) => {
    const raw = await workspace.previewProduction();
    if (!('segments' in raw)) throw new Error('缺少录制清单');
    workspace.previewProduction.mockResolvedValueOnce({ ...raw, token: 'plan', ...changes });
    const plan = await studio.previewProduction('book', 'e1');
    if (!('segments' in plan)) throw new Error('无法核对清单');
    return plan;
  };
  return { ...context, preview };
};

it('确认窗口区分待下载与新录，关闭后不继承重录许可，确认按钮连点只入队一次', async () => {
  const { instance, studio, workspace, tasks, dispose } = await setupProduction();
  const original = await workspace.previewProduction();
  if (!('segments' in original)) throw new Error('缺少录制清单');
  const plan: ProductionPlan = {
    ...original,
    warning: '第 1 段上次请求结果不明，重新录制可能重复计费。',
    token: 'plan',
  };
  workspace.previewProduction.mockResolvedValue(plan);
  const drama = studio.dramas[0];
  const episode = drama.episodes[0];
  const speakers = studioSpeakers(drama);
  const session = studio.getSession(drama.id, episode.id);
  const root = new TestElement('root');
  const open = ref(true);
  const app = renderer
    .createApp(() =>
      h(ProductionPreviewDialog, {
        drama,
        episode,
        session,
        speakers,
        modelValue: open.value,
        'onUpdate:modelValue': (value: boolean) => (open.value = value),
      })
    )
    .use(instance);
  const nodes = (node: TestElement): TestElement[] => [node, ...[...node.children].flatMap(nodes)];
  const text = (node: TestElement) =>
    nodes(node)
      .map((child) => child.text)
      .join('');
  const button = (label: string) => nodes(root).find((node) => node.tag === 'button' && text(node).includes(label));
  const accept = async () => {
    const box = nodes(root).find((node) => node.tag === 'label' && text(node).includes('已核对费用'));
    const input = box && nodes(box).find((node) => node.tag === 'input');
    if (!input) throw new Error('找不到重复计费确认');
    Object.assign(input, { checked: true });
    input.dispatchEvent(new Event('change'));
    await nextTick();
  };
  const reopen = async () => {
    open.value = false;
    await nextTick();
    open.value = true;
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    app.mount(root);
    await new Promise((resolve) => setImmediate(resolve));
    for (const label of ['新录 1 段', '可能重复计费', '1.00 元 / 分钟', '台词、角色名与音色引用'])
      expect(text(root)).toContain(label);
    const submit = '确认费用并开始录制';
    expect(button(submit)?.disabled).toBe(true);
    button(submit)?.onClick?.();
    expect(tasks.start).not.toHaveBeenCalled();
    await accept();
    expect(button(submit)?.disabled).toBe(false);
    await reopen();
    expect(button(submit)?.disabled).toBe(true);
    workspace.previewProduction.mockResolvedValueOnce({
      ...original,
      token: 'download',
      segments: [{ ...original.segments[0], action: 'download' }],
    });
    await reopen();
    expect(text(root)).toContain('无需新录');
    expect(text(root)).toContain('待下载 1 段');
    expect(button('继续下载并合成')).toBeDefined();
    expect(button(submit)).toBeUndefined();
    workspace.previewProduction.mockResolvedValueOnce(original);
    await reopen();
    expect(button('配置语音服务')).toBeDefined();
    expect(button(submit)).toBeUndefined();
    await reopen();
    await accept();
    button(submit)?.onClick?.();
    button(submit)?.onClick?.();
    await nextTick();
    expect(tasks.start).toHaveBeenCalledTimes(1);
    expect(tasks.start).toHaveBeenCalledWith(
      expect.objectContaining({ recording: expect.objectContaining({ acceptRisk: true }) })
    );
  } finally {
    app.unmount();
    dispose();
  }
});

it('播放失败先核对当前成片，损坏后恢复到待制作，不直接重录', async () => {
  const { studio, workspace, work, tasks, dispose } = setup(
    2,
    { mode: 'record', recording: { ...recording, master } },
    catalog
  );
  work.narratorVoiceId = voice.id;
  work.episodes[0].preparation = { stage: 'done', master, lines };
  await studio.initialize();
  await studio.checkMaster('book', 'e1', 'stale');
  expect(workspace.load).toHaveBeenCalledTimes(1);
  await studio.checkMaster('book', 'e1', master.id);
  expect(studio.masterFor('book', 'e1')).toEqual(master);
  work.episodes[0].preparation = { stage: 'produce', lines };
  await studio.checkMaster('book', 'e1', master.id);
  expect(studio.masterFor('book', 'e1')).toBeUndefined();
  expect(studio.stageFor('book', 'e1')).toBe('produce');
  expect(studio.masterIssue).toContain('成片缺失或损坏');
  expect(tasks.start).not.toHaveBeenCalled();
  dispose();
});

it('一次清单只提交一次版本和确认意图，发布成片后推进状态，清任务不影响回听', async () => {
  const { studio, task, tasks, jobs, preview, publish, dispose } = await setupProduction();
  const plan = await preview();
  const running: StudioTask = { ...task, id: 'record', mode: 'record', status: 'running', recording };
  tasks.start.mockResolvedValueOnce({ revision: 5, tasks: [running] });
  expect(await studio.startProduction({ ...plan }, false)).toBe(false);
  expect(await Promise.all([studio.startProduction(plan, false), studio.startProduction(plan, false)])).toEqual([
    true,
    false,
  ]);
  expect(tasks.start).toHaveBeenCalledTimes(1);
  expect(tasks.start).toHaveBeenCalledWith({
    operationId: expect.any(String),
    mode: 'record',
    dramaId: 'book',
    episodeId: 'e1',
    sourceRev: 2,
    recording: { token: 'plan', scriptRev: 3, reviewRev: 5, confirmed: true },
  });
  expect(studio.masterFor('book', 'e1')).toBeUndefined();
  expect(studio.stageFor('book', 'e1')).toBe('produce');
  await expect(preview()).rejects.toThrow('请先确认');
  publish({ revision: 6, tasks: [{ ...running, status: 'done', recording: { ...recording, completed: 1, master } }] });
  await nextTick();
  expect(studio.stageFor('book', 'e1')).toBe('done');
  jobs.clearCompleted();
  await nextTick();
  expect(jobs.tasks).toHaveLength(0);
  expect(studio.masterFor('book', 'e1')).toEqual(master);
  expect(studio.masterFor('other', 'e2')).toBeUndefined();
  dispose();
});

it('方舟输入审核快捷处理等待取消回执，按当前模型只发一次，勾选之前不修改也不录音', async () => {
  const { studio, instance, tasks, workspace, dispose } = await setupProduction({
    mode: 'record',
    status: 'blocked',
    reason: 'RECEIPT_UNKNOWN',
    recording: {
      ...recording,
      firstLine: 1,
      lastLine: 1,
      diagnostic: { action: 'generate', kind: 'service', errorCode: 'InputTextSensitiveContentDetected' },
    },
  });
  const settings = useSettingsStore(instance);
  settings.snapshot.activeModelId = 'example';
  settings.snapshot.models = [
    {
      id: 'example',
      model: 'deepseek-flash',
      provider: 'deepseek',
      label: '测试',
      baseUrl: 'https://example.invalid/v1',
      hasKey: true,
      configured: true,
      preset: false,
      proxyMode: 'direct',
      customProxyUrl: '',
      effort: null,
      capability: { levels: [], defaultLevel: null },
    },
  ];
  const drama = studio.dramas.find((item) => item.id === 'book')!;
  const scope = effectScope();
  const collapsed = ref(true);
  const locate = rs.fn();
  const review = scope.run(() =>
    useContentReview('book', 'e1', useEpisodeStudio({ drama, episode: drama.episodes[0] }), collapsed, locate)
  )!;
  try {
    expect(review.rejected.value).toEqual([1, 1]);
    review.reviewRejected();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(workspace.reviewContent).not.toHaveBeenCalled();
    tasks.control.mockResolvedValueOnce({ revision: 5, tasks: [] });
    review.reviewRejected();
    review.reviewRejected();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tasks.control).toHaveBeenCalledTimes(2);
    expect(tasks.control).toHaveBeenCalledWith({ id: 't', run: 1, action: 'cancel' });
    expect(workspace.reviewContent).toHaveBeenCalledTimes(1);
    expect(workspace.reviewContent).toHaveBeenCalledWith(
      expect.objectContaining({
        episodeId: 'e1',
        starts: [0],
        sourceRev: 2,
        scriptRev: 3,
        reviewRev: 5,
        director: { modelId: 'example', model: 'deepseek-flash', baseUrl: 'https://example.invalid/v1' },
      })
    );
    expect(collapsed.value).toBe(false);
    expect(locate).toHaveBeenCalledWith(0);
    expect(review.proposals.value[0]).toMatchObject({ start: 0, before: '第一集', number: 1 });
    await review.apply();
    expect(workspace.save).not.toHaveBeenCalled();
    review.accepted.value = [0];
    workspace.save.mockResolvedValueOnce({
      id: 'book',
      review: { lines: [{ ...lines[0], spokenText: '开场白' }], stage: 'review', reviewRev: 6, scriptRev: 3 },
    });
    await review.apply();
    expect(workspace.save).toHaveBeenCalledWith(
      expect.objectContaining({ edit: { action: 'polish', changes: [{ start: 0, text: '开场白' }] } })
    );
    expect(studio.getSession('book', 'e1').lines[0]).toMatchObject({ text: '开场白', originalText: '第一集' });
    expect(review.proposals.value).toEqual([]);
    expect(tasks.start).not.toHaveBeenCalled();
  } finally {
    scope.stop();
    dispose();
  }
});

it('待核账任务不能直接继续，恢复前核对剩余范围，重录风险单独确认', async () => {
  const { studio, task, tasks, jobs, preview, dispose } = await setupProduction({
    mode: 'record',
    status: 'blocked',
    reason: 'RECEIPT_UNKNOWN',
    recording,
  });
  jobs.togglePause(jobs.tasks[0]);
  expect(tasks.control).not.toHaveBeenCalled();
  await expect(preview()).rejects.toThrow('重新核对');
  const plan = await preview({ taskId: task.id, warning: '第 1 段可能重复计费' });
  expect(await studio.startProduction(plan, false)).toBe(false);
  expect(tasks.start).not.toHaveBeenCalled();
  tasks.start.mockRejectedValueOnce(new Error('提交结果未知'));
  expect(await studio.startProduction(plan, true)).toBe(false);
  expect(tasks.start).toHaveBeenCalledWith(
    expect.objectContaining({
      recording: { token: 'plan', scriptRev: 3, reviewRev: 5, confirmed: true, acceptRisk: true },
    })
  );
  expect(tasks.list).toHaveBeenCalledTimes(2);
  expect(await studio.startProduction(plan, true)).toBe(false);
  expect(tasks.start).toHaveBeenCalledTimes(1);
  expect(studio.submitting).toBe(false);
  dispose();
});

it('换声使旧清单和迟到的成片失效，后台任务由工作区收尾', async () => {
  const { studio, task, tasks, preview, publish, dispose } = await setupProduction();
  const plan = await preview();
  studio.dramas = [{ ...studio.dramas[0], narratorVoiceId: 'ark:other' }];
  await nextTick();
  expect(await studio.startProduction(plan, false)).toBe(false);
  expect(tasks.start).not.toHaveBeenCalled();
  publish({ revision: 5, tasks: [{ ...task, id: 'record', mode: 'record', recording: { ...recording, master } }] });
  await nextTick();
  expect(studio.masterFor('book', 'e1')).toBeUndefined();
  expect(studio.stageFor('book', 'e1')).toBe('cast');
  dispose();
});

it('重开从工作区读取本集成片，音色服务不可用也能离线回听，旧完成任务不能替代文件', async () => {
  for (const ready of [true, false]) {
    const { studio, work, tasks, dispose } = setup(2, { mode: 'record', recording: { ...recording, master } });
    work.narratorVoiceId = voice.id;
    work.episodes[0].preparation = {
      stage: 'done',
      scriptRev: 3,
      reviewRev: 5,
      lines,
      master: ready ? master : undefined,
    };
    await studio.initialize();
    expect(studio.masterFor('book', 'e1')).toEqual(ready ? master : undefined);
    expect(studio.stageFor('book', 'e1') === 'done').toBe(ready);
    expect(tasks.result).not.toHaveBeenCalled();
    expect(tasks.start).not.toHaveBeenCalled();
    dispose();
  }
});

it('读取作品期间后台刚发布成片，首次进入即可播放', async () => {
  const { studio, task, work, workspace, publish, dispose } = setup(
    2,
    { mode: 'record', status: 'running', recording },
    catalog
  );
  work.narratorVoiceId = voice.id;
  work.episodes[0].preparation = { stage: 'produce', scriptRev: 3, reviewRev: 5, lines };
  workspace.load.mockImplementationOnce(async () => {
    publish({ revision: 5, tasks: [{ ...task, status: 'done', recording: { ...recording, master } }] });
    return { dramas: [work], voices: [], activity: {} };
  });
  await studio.initialize();
  expect(studio.masterFor('book', 'e1')).toEqual(master);
  dispose();
});

it('制作清单只传版本定位信息，重开重新读取，旧模拟入口和完成通知不再生成成片', async () => {
  const { studio, workspace, work, tasks, dispose, publish, task } = setup(2, { directed: true }, catalog);
  work.narratorVoiceId = voice.id;
  work.episodes[0].preparation = { stage: 'produce', scriptRev: 3, reviewRev: 5, directed: true, lines };
  await studio.initialize();
  const drama = studio.dramas[0];
  const episode = drama.episodes[0];
  const { session, handleNext, handleStart, confirming } = useEpisodeStudio({ drama, episode });
  expect(session.stage).toBe('produce');
  for (let i = 0; i < 2; i++) {
    await handleNext();
    expect(confirming.value).toBe(true);
    await studio.previewProduction(drama.id, episode.id);
    confirming.value = false;
  }
  expect(workspace.previewProduction).toHaveBeenCalledTimes(2);
  expect(workspace.previewProduction).toHaveBeenCalledWith({
    id: 'book',
    episodeId: 'e1',
    sourceRev: 2,
    scriptRev: 3,
    reviewRev: 5,
  });
  handleStart();
  await studio.startTask(drama, episode);
  publish({ revision: 5, tasks: [{ ...task, mode: 'record', status: 'running' }] });
  publish({ revision: 6, tasks: [{ ...task, mode: 'record', status: 'done' }] });
  await nextTick();
  expect(session.stage).toBe('produce');
  expect(tasks.start).not.toHaveBeenCalled();
  expect(workspace.save).not.toHaveBeenCalled();
  dispose();
});

it('校对版本变化时拒绝迟到清单，换声后旧确认失效', async () => {
  const { studio, workspace, work, dispose } = setup(2, { directed: true }, catalog);
  work.narratorVoiceId = voice.id;
  work.episodes[0].preparation = { stage: 'produce', scriptRev: 1, reviewRev: 2, directed: true, lines };
  await studio.initialize();
  const session = studio.getSession('book', 'e1');
  const pending = studio.previewProduction('book', 'e1');
  session.reviewRev = 3;
  await expect(pending).rejects.toThrow('重新核对');
  studio.voices = [...studio.voices, { ...studio.voices[0], id: 'ark:replaced' }];
  studio.dramas = [{ ...studio.dramas[0], narratorVoiceId: 'ark:replaced' }];
  await nextTick();
  expect(session.stage).toBe('review');
  expect(session.voiceSnapshot).toBe('');
  await expect(studio.previewProduction('book', 'e1')).rejects.toThrow('先确认');
  expect(workspace.previewProduction).toHaveBeenCalledTimes(1);
  dispose();
});

it('角色配音只要求本集出场者，心声和对白共用选声，未署名的台词留到校对', async () => {
  const { studio, work, workspace, dispose } = setup(2, { directed: true }, catalog);
  const hero = { id: 'hero', name: '宋怀昭', voiceId: voice.id, role: 'lead' as const, description: '' };
  work.characters = [hero, { ...hero, id: 'other', name: '老陈', voiceId: 'ark:gone' }];
  work.episodes[0].preparation = {
    stage: 'cast',
    directed: true,
    lines: [
      { start: 0, end: 1, speaker: hero.id, kind: 'dialogue' },
      { start: 1, end: 2, speaker: hero.id, kind: 'thought' },
      { start: 2, end: 3, speaker: '', issue: '请确认说话人' },
    ],
  };
  await studio.initialize();
  const drama = studio.dramas[0];
  const { session, missing, handleNext, issues } = useEpisodeStudio({ drama, episode: drama.episodes[0] });
  expect(missing.value).toEqual([]);
  workspace.invalidBindings.mockResolvedValueOnce([{ speaker: hero.id, voiceId: voice.id }]);
  expect(await studio.checkBindings(drama.id)).toBe(true);
  expect(missing.value).toEqual(['宋怀昭']);
  expect(studio.castVoice('other', hero)?.id).toBe(voice.id);
  handleNext();
  expect(session.stage).toBe('cast');
  await studio.checkBindings(drama.id);
  workspace.save.mockResolvedValueOnce({
    id: work.id,
    review: { ...work.episodes[0].preparation, stage: 'review', reviewRev: 1 },
  });
  await handleNext();
  expect(session.stage).toBe('review');
  expect(issues.value).toBe(1);
  dispose();
});

it('选角只合并已提交的候选行，保留其他原文与疑点，失败时可重试', async () => {
  const { studio, workspace, work, dispose } = setup(2, { directed: true }, catalog);
  const candidate = { episodeId: 'e1', name: '导航女声', scriptRev: 3 };
  const role = { id: 'temp', name: candidate.name, description: '', role: 'supporting' as const, voiceId: voice.id };
  work.episodes[0].preparation = {
    stage: 'cast',
    directed: true,
    lines: [
      { start: 0, end: 1, speaker: '', kind: 'broadcast', candidate: candidate.name, candidateRev: 3 },
      { start: 1, end: 3, speaker: '', issue: '请核对原文' },
    ],
  };
  await studio.initialize();
  const { session, missing, handleNext } = useEpisodeStudio({
    get drama() {
      return studio.dramas[0];
    },
    episode: studio.dramas[0].episodes[0],
  });
  const before = session.lines;
  expect(missing.value).toEqual([candidate.name]);
  handleNext();
  expect(session.stage).toBe('cast');
  workspace.save.mockRejectedValueOnce(new Error('未保存'));
  expect(await studio.linkCharacter('book', candidate, role)).toBe(false);
  expect(session.lines).toBe(before);
  expect(studio.dramas[0].characters).toHaveLength(0);
  workspace.save.mockResolvedValueOnce({
    id: 'book',
    characterId: 'nav',
    linked: [{ start: 0, end: 1, speaker: 'nav', kind: 'broadcast' }],
  });
  expect(await studio.linkCharacter('book', candidate, role)).toBe(true);
  expect(studio.dramas[0].characters[0].id).toBe('nav');
  expect(session.lines[0]).toMatchObject({ text: '第', speaker: 'nav', kind: 'broadcast' });
  expect(session.lines[1]).toBe(before[1]);
  expect(missing.value).toEqual([]);
  workspace.save.mockResolvedValueOnce({
    id: work.id,
    review: {
      stage: 'review',
      reviewRev: 1,
      lines: [
        { start: 0, end: 1, speaker: 'nav', kind: 'broadcast' },
        { start: 1, end: 3, speaker: '', issue: '请核对原文' },
      ],
    },
  });
  await handleNext();
  expect(session.stage).toBe('review');
  dispose();
});

it('恢复时跳过旧稿、其他作品和其他阶段的完成记录，保留其余作品进度', async () => {
  for (const target of [{ sourceRev: 1 }, { dramaId: 'wrong' }, { mode: 'record' }] as const) {
    const { studio, tasks, jobs, dispose } = setup(2, target);
    await studio.initialize();
    expect(tasks.result).not.toHaveBeenCalled();
    expect(studio.stageFor('book', 'e1')).toBe('source');
    expect(studio.stageFor('other', 'e2')).toBe('review');
    expect(jobs.error).toBe(false);
    dispose();
  }
});

it('读工作区后刚完成同版分析，仍能从任务队列补回结果', async () => {
  const { studio, tasks, dispose } = setup(2);
  await studio.initialize();
  expect(tasks.result).toHaveBeenCalledTimes(1);
  expect(studio.stageFor('book', 'e1')).toBe('cast');
  expect(studio.getSession('book', 'e1').lines[0].text).toBe('第一集');
  dispose();
});

it('工作区读取时同一原稿重新分析完成，旧版剧本和旧校对进度不能覆盖新结果', async () => {
  const { studio, tasks, task, work, workspace, publish, dispose } = setup(2);
  task.directed = true;
  task.status = 'running';
  work.episodes[0].preparation = { lines, directed: true, stage: 'review' };
  workspace.load.mockImplementationOnce(async () => {
    publish({ revision: 5, tasks: [{ ...task, status: 'done' }] });
    return { dramas: [work], voices: [], activity: {} };
  });
  tasks.result.mockResolvedValueOnce([{ start: 0, end: 3, speaker: '', candidate: '司机', kind: 'dialogue' }]);
  await studio.initialize();
  const session = studio.getSession('book', 'e1');
  expect(session.stage).toBe('cast');
  expect(session.lines[0]).toMatchObject({ speaker: '', candidate: '司机', kind: 'dialogue' });
  expect(tasks.result).toHaveBeenCalledTimes(1);
  expect(tasks.start).not.toHaveBeenCalled();
  dispose();
});

it('打开工作区前已完成的 AI 剧本直接用工作区快照，不逐集重复读取', async () => {
  const { studio, tasks, task, work, dispose } = setup(2);
  task.directed = true;
  work.episodes[0].preparation = { lines, directed: true, stage: 'cast' };
  await studio.initialize();
  expect(studio.getSession('book', 'e1').lines[0].text).toBe('第一集');
  expect(tasks.result).not.toHaveBeenCalled();
  dispose();
});

it('桌面空库只读取真实作品和创作记录，不传入开发样例', async () => {
  const { studio, workspace, dispose } = setup(1);
  workspace.load.mockResolvedValueOnce({ dramas: [], voices: [], activity: { '2026-01-01': 1 } });
  await studio.initialize();
  expect(workspace.load).toHaveBeenCalledWith();
  expect(studio.dramaCount).toBe(0);
  expect(studio.recentEpisodes).toEqual([]);
  expect(studio.activity).toEqual({ '2026-01-01': 1 });
  dispose();
});

it('作品归档后，迟到的编导提交结果不能把它加回列表或最近编辑', async () => {
  const { studio, tasks, work, workspace, publish, dispose } = setup(1);
  work.latestId = 'e1';
  await studio.initialize();
  expect(studio.recentEpisodes).toHaveLength(1);
  let finish!: (state: TaskSnapshot) => void;
  tasks.start.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const drama = studio.dramas[0];
  const submitting = studio.startTask(drama, drama.episodes[0], {
    modelId: 'demo',
    model: 'text',
    baseUrl: 'https://model.example/v1',
  });
  await nextTick();
  expect(tasks.start).toHaveBeenCalledTimes(1);
  expect(await studio.removeDrama(drama.id)).toBe(true);
  expect(workspace.save).toHaveBeenCalledWith({ kind: 'archive', id: drama.id });
  publish({ revision: 6, tasks: [] });
  finish({ revision: 5, tasks: [] });
  await submitting;
  expect(studio.dramas.map(({ id }) => id)).toEqual(['other']);
  expect(studio.recentEpisodes).toEqual([]);
  expect(tasks.result).not.toHaveBeenCalled();
  dispose();
});

it('新稿不会由本地聊天指令或普通下一步提交，显式确认只传当前集和公开模型标识', async () => {
  const { studio, tasks, task, dispose } = setup(1);
  await studio.initialize();
  const drama = studio.dramas[0];
  const episode = drama.episodes[0];
  const { handleNext, handleCommand, session } = useEpisodeStudio({ drama, episode });
  handleNext();
  handleCommand('开始分析原稿');
  expect(session.messages[0].answer).toContain('确认并分析原稿');
  expect(tasks.start).not.toHaveBeenCalled();
  const director = { modelId: 'demo', model: 'text', baseUrl: 'https://model.example/v1' };
  tasks.start.mockResolvedValueOnce({
    revision: 5,
    tasks: [{ ...task, id: 'new', sourceRev: 2, directed: true, status: 'running' }],
  });
  await studio.startTask(drama, episode, director);
  await studio.startTask(drama, episode, director);
  expect(tasks.start).toHaveBeenCalledTimes(1);
  expect(tasks.start).toHaveBeenCalledWith({
    director,
    operationId: expect.any(String),
    mode: 'prepare',
    dramaId: drama.id,
    episodeId: episode.id,
    sourceRev: 2,
  });
  expect(tasks.result).not.toHaveBeenCalled();
  dispose();
});

it('重新分析失败、取消时沿用上一版剧本，再次确认且分析完成才切换到新稿', async () => {
  const { studio, tasks, task, publish, dispose } = setup(2);
  await studio.initialize();
  const drama = studio.dramas[0];
  const episode = drama.episodes[0];
  const session = studio.getSession(drama.id, episode.id);
  session.stage = 'review';
  const previous = session.lines;
  const director = { modelId: 'demo', model: 'text', baseUrl: 'https://model.example/v1' };
  const directed: StudioTask = { ...task, id: 'new', directed: true, status: 'running' };
  tasks.start.mockResolvedValueOnce({ revision: 5, tasks: [directed] });
  await studio.startTask(drama, episode, director);
  publish({ revision: 6, tasks: [{ ...directed, status: 'failed' }] });
  expect(session.lines).toBe(previous);
  publish({ revision: 7, tasks: [] });
  expect(session.stage).toBe('review');
  expect(session.lines).toBe(previous);
  tasks.start.mockResolvedValueOnce({ revision: 8, tasks: [directed] });
  await studio.startTask(drama, episode, director);
  tasks.result.mockResolvedValueOnce([{ start: 0, end: 3, kind: 'thought', speaker: '', candidate: '宋怀昭' }]);
  publish({ revision: 9, tasks: [{ ...directed, status: 'done' }] });
  await nextTick();
  expect(session.stage).toBe('cast');
  expect(session.lines).toEqual([{ start: 0, text: '第一集', kind: 'thought', speaker: '', candidate: '宋怀昭' }]);
  dispose();
});

it('单集结果读取失败不挡启动，再次点击时即使任务已去重也能恢复', async () => {
  const { studio, tasks, jobs, dispose } = setup(2);
  tasks.result.mockRejectedValueOnce(new Error('结果暂不可读'));
  await studio.initialize();
  expect(jobs.error).toBe(true);
  expect(studio.stageFor('other', 'e2')).toBe('review');
  expect(studio.stageFor('book', 'e1')).toBe('source');
  expect(studio.getSession('book', 'e1').result).toBe('failed');
  const work = studio.dramas[0];
  await studio.startTask(work, work.episodes[0]);
  expect(studio.stageFor('book', 'e1')).toBe('cast');
  expect(studio.getSession('book', 'e1').result).toBeUndefined();
  expect(tasks.result).toHaveBeenCalledTimes(2);
  expect(tasks.start).not.toHaveBeenCalled();
  dispose();
});

it('任务列表异常只提示任务错误，已入库的工作稿正常恢复', async () => {
  const { studio, tasks, jobs, dispose } = setup(2);
  tasks.list.mockRejectedValueOnce(new Error('任务列表暂不可读'));
  await studio.initialize();
  expect(jobs.error).toBe(true);
  expect(studio.dramas).toHaveLength(2);
  expect(studio.stageFor('other', 'e2')).toBe('review');
  dispose();
});

it('右侧改派等本地提交后才回显，只提交选中行的位置，重开可撤销，不产生制作任务', async () => {
  const { studio, workspace, work, tasks, dispose } = setup(2, { directed: true }, catalog);
  work.narratorVoiceId = voice.id;
  const original: LineRange[] = [
    { start: 0, end: 1, speaker: '', issue: '请确认说话人' },
    { start: 1, end: 2, speaker: '', issue: '请确认说话人' },
    { start: 2, end: 3, speaker: '@narrator' },
  ];
  const review = { stage: 'review' as const, scriptRev: 4, reviewRev: 3, directed: true, lines: original };
  work.episodes[0].preparation = review;
  await studio.initialize();
  const drama = studio.dramas[0];
  const { session, selected, handleNext, handleCommand, handleUndo } = useEpisodeStudio({
    drama,
    episode: drama.episodes[0],
  });
  await handleNext();
  handleCommand('改为旁白');
  expect(workspace.save).not.toHaveBeenCalled();
  const changed = {
    ...review,
    reviewRev: 4,
    previous: original,
    lines: original.map(({ start, end }) => ({ start, end, speaker: '@narrator' })),
  };
  workspace.save.mockResolvedValueOnce({ id: work.id, review: changed });
  selected.value = [0, 1];
  handleCommand('改为旁白');
  expect(session.lines[0].speaker).toBe('');
  expect(studio.saving).toBe(true);
  await studio.flush();
  await nextTick();
  expect(workspace.save).toHaveBeenCalledWith({
    kind: 'review',
    id: work.id,
    episodeId: 'e1',
    sourceRev: 2,
    scriptRev: 4,
    reviewRev: 3,
    edit: { action: 'assign', starts: [0, 1], speaker: '@narrator' },
  });
  expect(session.lines.map((line) => line.text).join('')).toBe('第一集');
  expect(session.previous?.[0].speaker).toBe('');
  expect(session.reviewRev).toBe(4);
  expect(selected.value).toEqual([]);
  workspace.save.mockResolvedValueOnce({ id: work.id, review: { ...review, reviewRev: 5 } });
  handleUndo();
  await studio.flush();
  expect(session.lines[0].speaker).toBe('');
  expect(session.previous).toBeUndefined();
  expect(tasks.start).not.toHaveBeenCalled();
  dispose();
});

it('确认归属由主进程回执推进，保存失败只回读本集并保留可撤销记录', async () => {
  const { studio, workspace, work, tasks, dispose } = setup(2, { directed: true }, catalog);
  work.narratorVoiceId = voice.id;
  const review = {
    stage: 'review' as const,
    scriptRev: 4,
    reviewRev: 3,
    directed: true,
    lines,
    previous: [{ start: 0, end: 3, speaker: '', issue: '请确认说话人' }],
  };
  work.episodes[0].preparation = review;
  await studio.initialize();
  const drama = studio.dramas[0];
  const { session, handleNext } = useEpisodeStudio({ drama, episode: drama.episodes[0] });
  expect(session.previous?.[0].text).toBe('第一集');
  workspace.save.mockRejectedValueOnce(new Error('确认回执丢失'));
  await handleNext();
  expect(session.stage).toBe('review');
  expect(session.reviewError).toBe(true);
  work.episodes[0].preparation = { ...review, stage: 'produce', reviewRev: 4 };
  await studio.reloadReview(work.id, 'e1');
  expect(session.reviewError).toBe(false);
  expect(session.stage).toBe('produce');
  expect(session.voiceSnapshot).toContain(voice.id);
  expect(workspace.save).toHaveBeenCalledTimes(1);
  expect(tasks.start).not.toHaveBeenCalled();
  dispose();
});
