import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { createSSRApp, h, nextTick } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { getThinkingCapability } from '@soundripple/shared';
import TaskCenter from '@/components/business/task-center/index.vue';
import { createAppRouter } from '@/router';
import EpisodeList from '@/views/drama-workspace/components/episode-list/index.vue';
import ProductionPreview from '@/views/episode-studio/components/production-preview/index.vue';
import LineReview from '@/views/episode-studio/components/line-review/index.vue';
import StudioDesk from '@/views/episode-studio/components/studio-desk/index.vue';
import StudioAgent from '@/views/episode-studio/components/studio-agent/index.vue';
import AnalysisSubmit from '@/views/episode-studio/components/studio-desk/analysis-submit.vue';
import StudioProgress from '@/views/episode-studio/components/studio-progress/index.vue';
import RecentCard from '@/views/workbench/components/recent-card/index.vue';
import { useEpisodeStudio } from '@/views/episode-studio/composables/use-episode-studio';
import { useSettingsStore, useStudioStore, useStudioTasksStore, useSourceExtractionStore } from '@/stores';
import {
  compareLineText,
  contentRisks,
  requestedLines,
  rejectedRange,
  analyzeScript,
  episodeAction,
  assignLines,
  splitLine,
  studioSpeakers,
  voiceSnapshot,
  narrator,
  getScriptRows,
  formatScript,
} from '@/utils';
import type { EpisodeTask, ScriptLine } from '@/types';
import { previewDramas, previewVoices } from '@/views/component-preview/workbench';
import { renderPage } from './render-page';

const drama = previewDramas[0];
const speakers = studioSpeakers(drama);

it('合规提示不等同于方舟判罚，报错仅定位确切输入段，手动范围不能扩大', () => {
  expect(contentRisks('十六岁那年警官来访。')).toEqual([]);
  expect(contentRisks('书上讲述检验尸体，还有验尸。')).toEqual(['检验尸体', '验尸']);
  const task = {
    status: 'blocked',
    recording: {
      firstLine: 31,
      lastLine: 54,
      diagnostic: { action: 'generate', kind: 'service', errorCode: 'InputTextSensitiveContentDetected' },
    },
  } as EpisodeTask;
  expect(rejectedRange(task, 115)).toEqual([31, 54]);
  expect(rejectedRange(task, 53)).toBeUndefined();
  for (const code of [
    'OutputTextSensitiveContentDetected',
    'InputTextSensitiveContentDetected.PolicyViolation',
    'InputAudioSensitiveContentDetected',
    'InvalidParameter',
  ]) {
    task.recording!.diagnostic!.errorCode = code;
    expect(rejectedRange(task, 115)).toBeUndefined();
  }
  expect(requestedLines('第 31–54 句 · 旁白、少年 违规了', 115)).toEqual(Array.from({ length: 24 }, (_, i) => 31 + i));
  expect(requestedLines('第33句风险', 115)).toEqual([33]);
  for (const value of ['第0句', '第31-116句', '第54-31句', '第1句和第4句'])
    expect(requestedLines(value, 115)).toEqual([]);
});

it('制作台与最近创作回听同一版成片，保留 TXT 导出且不显示原生播放条', async () => {
  const instance = createPinia();
  const studio = useStudioStore(instance);
  studio.dramas = [drama];
  const episode = studio.recentEpisodes[0];
  const session = studio.getSession(drama.id, episode.id);
  session.stage = 'done';
  session.master = { id: '10609d13-2399-4ad9-922c-359a97df2dcb', durationMs: 98000 };
  const desk = await renderToString(createSSRApp(StudioDesk, { drama, episode }).use(instance));
  const recent = await renderToString(createSSRApp(RecentCard, { episode, playing: '' }).use(instance));
  for (const html of [desk, recent]) {
    expect(html).toContain('soundripple://master/' + session.master.id);
    expect(html).toContain('01:38');
    expect(html).toContain('回听进度');
    expect(html).not.toMatch(/<audio[^>]*controls|无声|模拟整集制作/);
  }
  expect(desk).toContain('导出成品');
  expect(desk).toContain('WAV');
  expect(desk).toContain('导出 TXT');
  expect(desk).toContain('WAV + LRC');
  expect(desk).toMatch(/popover="auto"[^>]*aria-label="音量控制"/);
  expect(recent).not.toContain('音量控制');
  expect(recent).toContain('回听成品');
  expect(recent).not.toContain('导出成品');
  session.master = undefined;
  const demo = await renderToString(createSSRApp(StudioDesk, { drama, episode }).use(instance));
  expect(demo).toContain('导出 TXT');
  expect(demo).not.toContain('导出成品');
});

it('导出不打断回听，任务中心可取消、换位置、定位文件，旧版不能重新提交', async () => {
  const instance = createPinia();
  const studio = useStudioStore(instance);
  const jobs = useStudioTasksStore(instance);
  const episode = drama.episodes[0];
  studio.dramas = [drama];
  const session = studio.getSession(drama.id, episode.id);
  session.stage = 'done';
  session.master = { id: 'master-1', durationMs: 98000 };
  const router = createAppRouter();
  await router.push({ name: 'episode', params: { dramaId: drama.id, episodeId: episode.id } });
  const center = () => renderToString(createSSRApp(TaskCenter, { compact: true }).use(instance).use(router));
  const desk = () => renderToString(createSSRApp(StudioDesk, { drama, episode }).use(instance));
  const task: EpisodeTask = {
    id: 'out',
    dramaId: drama.id,
    episodeId: episode.id,
    mode: 'export',
    status: 'running',
    progress: 35,
    lineCount: 0,
    delivery: { masterId: session.master.id, filename: '开篇.wav' },
  };
  jobs.tasks = [task];
  const running = await desk();
  for (const item of ['导出中 35%', 'soundripple://master/master-1', '导出 TXT', '取消导出'])
    expect(running).toContain(item);
  const floating = await renderToString(createSSRApp(TaskCenter).use(instance).use(router));
  expect(floating).toContain('task-center__glyph');
  expect(floating).not.toContain('base-crystal-loading');
  const progress = await center();
  expect(progress).not.toContain('task-center__glyph');
  for (const item of ['成品导出', '35%', '开篇.wav', '取消导出']) expect(progress).toContain(item);
  expect(progress).not.toMatch(/暂停|重试|模拟整集制作/);
  const list = await renderToString(createSSRApp(EpisodeList, { drama, keyword: '', descending: false }).use(instance));
  expect(list).toContain('已完成');
  expect(list).toContain('导出中 · 查看进度');
  task.status = 'failed';
  task.reason = 'EXPORT_SPACE';
  for (const html of [await desk(), await center()]) {
    expect(html).toContain('磁盘空间不足');
    expect(html).toContain('重新选位置');
  }
  session.master = { id: 'master-2', durationMs: 8000 };
  expect(await desk()).toContain('导出成品');
  const previous = await center();
  expect(previous).toContain('旧版');
  expect(previous).not.toContain('重新选位置');
  task.status = 'done';
  expect(await center()).toContain('打开所在目录');
});

it('真实录制仅展示已处理的段数、当前句和回执用量，恢复入口始终先看清单', async () => {
  const task: EpisodeTask = {
    dramaId: drama.id,
    episodeId: drama.episodes[0].id,
    mode: 'record',
    status: 'running',
    progress: 50,
    lineCount: 6,
    recording: {
      phase: 'recording',
      ordinal: 2,
      completed: 1,
      total: 2,
      durationMs: 63000,
      firstLine: 7,
      lastLine: 17,
      roles: ['宋怀昭', '旁白'],
    },
  };
  const render = () =>
    renderToString(
      createSSRApp(StudioProgress, { task, title: '开篇', count: 48, canRecover: true }).use(createPinia())
    );
  const html = await render();
  for (const item of ['正在录制第 2 段', '第 7–17 句', '宋怀昭、旁白', '1 / 2 段就绪', '63.00 秒', '后台运行'])
    expect(html).toContain(item);
  expect(html).not.toMatch(/本地演示|模拟|50%/);
  task.status = 'blocked';
  task.reason = 'RECEIPT_UNKNOWN';
  const blocked = await render();
  expect(blocked).toContain('可能重复计费');
  expect(blocked).toContain('核对剩余范围');
  expect(blocked).not.toContain('重试');
  for (const [errorCode, statusCode, explanation] of [
    ['InputTextSensitiveContentDetected', 400, '输入文本未通过'],
    ['InputAudioSensitiveContentDetected.PolicyViolation', 400, '参考音频可能涉及版权限制'],
    ['OutputAudioSensitiveContentDetected', 400, '生成的音频未通过'],
    ['SpeechContentNotSpecifiedByPrompt', 400, '未识别到完整台词'],
    ['RateLimitExceeded.EndpointRPMExceeded', 429, '接入点每分钟请求数'],
    ['FutureCode', 503, '服务或网关异常'],
  ] as const) {
    task.recording!.diagnostic = { action: 'generate', kind: 'service', statusCode, errorCode, requestId: 'req-42' };
    const failure = await render();
    for (const item of [explanation, errorCode, 'HTTP ' + statusCode, 'req-42', '可能重复计费', '核对剩余范围'])
      expect(failure).toContain(item);
    expect(failure).not.toContain('方舟尚未返回');
  }
  delete task.recording!.diagnostic;
  task.status = 'failed';
  task.reason = 'RECORDING_DOWNLOAD';
  expect(await render()).toContain('继续下载');
});

it('单集工作区脱离常规布局，仍保留标题栏与窗口控制', async () => {
  const html = await renderPage('/drama/old-house/episode/old-house-1?from=drama', [drama]);
  expect(html).toContain('返回作品');
  expect(html).toContain('原稿确认');
  expect(html).toContain('AI 编导');
  expect(html).toContain('class="window-controls"');
  expect(html).not.toContain('app-sidebar');
  expect(html).not.toContain('app-shell');
});

it('示例同时有旁白、前置和后置署名以及待确认的无署名对白', () => {
  const text = drama.episodes[0].script!;
  const lines = analyzeScript(text, speakers);
  expect(lines.filter((line) => line.issue).map((line) => line.text)).toEqual(['“再往前开一点。”']);
  expect(lines.filter((line) => line.speaker === 'shen').map((line) => line.text)).toEqual([
    '“走过。”',
    '“很久以前，外公就住在这里。”',
  ]);
  expect(lines.find((line) => line.text === '“这条路，你走过？”')?.speaker).toBe('lin');
  expect(lines[0].speaker).toBe(narrator);
  expect(lines.map((line) => line.text).join('')).toBe(text.replaceAll('\n', ''));
  for (const line of lines) expect(text.slice(line.start, line.start + line.text.length)).toBe(line.text);
});

it('被称呼者与陌生署名不会自动成为旁白或发言人', () => {
  const lines = analyzeScript('“林远，等等！”\r\n电话女声：您拨打的号码无人接听。', speakers);
  expect(lines.map((line) => line.speaker)).toEqual(['', '']);
  expect(lines.every((line) => line.issue)).toBe(true);
});

it('阅读和导出共用原文顺序，心声沿用角色，候选人和无依据的台词标明待确认', () => {
  const cast = [{ id: 'song', name: '宋怀昭', voiceId: '' }, ...speakers];
  const lines: ScriptLine[] = [
    { start: 1, text: '喂？老陈？', speaker: 'song', kind: 'dialogue' },
    { start: 7, text: '宋怀昭拿下手机瞄了眼，一格信号都没了，心里犯嘀咕，', speaker: narrator, kind: 'narration' },
    { start: 32, text: '好端端的怎么没信号了。', speaker: 'song', kind: 'thought' },
    { start: 45, text: '前方左转。', speaker: '', candidate: '导航女声', kind: 'broadcast' },
    { start: 55, text: '喂？老陈？', speaker: '', kind: 'dialogue' },
  ];
  expect(formatScript(getScriptRows(lines, cast))).toBe(
    [
      '宋怀昭：喂？老陈？',
      '旁白：宋怀昭拿下手机瞄了眼，一格信号都没了，心里犯嘀咕，',
      '宋怀昭（心声）：好端端的怎么没信号了。',
      '导航女声（播报 · 待确认）：前方左转。',
      '待确认：喂？老陈？',
    ].join('\n')
  );
  const assigned = getScriptRows(assignLines(lines, [45], 'song'), cast);
  expect(assigned[3]).toMatchObject({ label: '宋怀昭', kind: '播报', issue: undefined });
  expect(assigned[4].issue).toBeTruthy();
});

it('未选任何音色也能直接查看整集剧本和导出 TXT', async () => {
  const pinia = createPinia();
  const episode = drama.episodes[0];
  const session = useStudioStore(pinia).getSession(drama.id, episode.id);
  session.stage = 'cast';
  session.lines = [
    { start: 0, text: '夜深了。', speaker: narrator, kind: 'narration' },
    { start: 5, text: '走吧。', speaker: '', candidate: '司机', kind: 'message', issue: '本剧尚未添加这个角色' },
  ];
  const html = await renderToString(createSSRApp(StudioDesk, { drama, episode }).use(pinia));
  for (const item of ['分角色剧本', '导出 TXT', '夜深了。', '司机', '群消息', '走吧。', '1 句待确认', '角色配音']) {
    expect(html).toContain(item);
  }
  expect(html).not.toContain('已略过篇末作者附言');
});

it('分角色剧本提示略过附言，原稿对照只弱化标记区间，保留换行和空白', async () => {
  const pinia = createPinia();
  const body = '夜深了。🌙\r\n\r\n';
  const note = 'PS：感谢大家的支持！';
  const episode = { ...drama.episodes[0], script: body + note + '  \n' };
  const session = useStudioStore(pinia).getSession(drama.id, episode.id);
  session.stage = 'cast';
  session.lines = [
    {
      start: 0,
      text: body.trim(),
      speaker: narrator,
      kind: 'narration',
      excluded: [
        { start: body.trim().length, end: body.length, reason: 'spacing' },
        { start: body.length, end: body.length + note.length, reason: 'author-note' },
      ],
    },
  ];
  const html = await renderToString(createSSRApp(StudioDesk, { drama, episode }).use(pinia));
  expect(html).toContain('共 1 句 · 已略过篇末作者附言');
  const original = html.match(/<div class="studio-desk__text"[^>]*>([\s\S]*?)<\/div>/u)?.[1];
  expect(original).toMatch(/<span class="studio-desk__author-note"[^>]*>PS：感谢大家的支持！<\/span>/u);
  expect(original?.replace(/<[^>]+>/gu, '')).toBe(episode.script);
  expect(html.split(note)).toHaveLength(2);
});

it('旧稿中已手动改派的篇末附言只在校对时提供略过操作，等待保存回执更新台词', async () => {
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  studio.isDesktop = true;
  const save = rs.spyOn(studio, 'saveReview').mockResolvedValue(true);
  const episode = { ...drama.episodes[0], script: '夜深了。\nPS：新书开了！求收藏！' };
  const { session, handleSkipAuthorNote, canSkipAuthorNote } = useEpisodeStudio({ drama, episode });
  const render = () => renderToString(createSSRApp(StudioDesk, { drama, episode }).use(pinia));
  const body: ScriptLine = { start: 0, text: '夜深了。', speaker: narrator, kind: 'narration' };
  const note = { ...body, start: 5, text: 'PS：新书开了！' };
  const end = { ...body, start: 13, text: '求收藏！' };
  session.lines = [body, note, end];
  session.stage = 'review';
  expect(canSkipAuthorNote.value).toBe(false);
  session.scriptRev = 1;
  expect(await render()).toContain('略过作者附言');
  expect(save).not.toHaveBeenCalled();
  handleSkipAuthorNote();
  expect(save).toHaveBeenCalledWith(drama.id, episode.id, { action: 'skipAuthorNote' });
  expect(session.lines).toHaveLength(3);
  session.reviewError = true;
  expect(await render()).not.toContain('略过作者附言');
  session.reviewError = false;
  session.lines = [{ ...body, text: episode.script.slice(0, end.start) }, end];
  expect(canSkipAuthorNote.value).toBe(false);
  session.lines = [{ ...body, excluded: [{ start: 5, end: episode.script.length, reason: 'author-note' }] }];
  expect(canSkipAuthorNote.value).toBe(false);
  handleSkipAuthorNote();
  expect(save).toHaveBeenCalledTimes(1);
});

it('台词对照保留两次修改间的文字、完整表情和纯增删内容', () => {
  expect(compareLineText('她走过石桥。', '他走过木桥。')).toEqual([
    { before: '她', after: '他' },
    { before: '走过', after: '走过' },
    { before: '石', after: '木' },
    { before: '桥。', after: '桥。' },
  ]);
  expect(compareLineText('早👩‍🎨', '早👩‍🚀').at(-1)).toEqual({ before: '👩‍🎨', after: '👩‍🚀' });
  expect(compareLineText('来了', '来了！').at(-1)).toEqual({ before: '', after: '！' });
  expect(compareLineText('快来', '来')[0]).toEqual({ before: '快', after: '' });
});

it('仅已采纳润色的台词展示原文、修改后内容和恢复原句入口', async () => {
  const originalText = '他快步走过石桥。';
  const spokenText = '他缓缓走过石桥。';
  const lines: ScriptLine[] = [
    { start: 0, speaker: narrator, originalText, spokenText, text: spokenText },
    { start: originalText.length, speaker: narrator, text: '天亮了。' },
  ];
  const source = originalText + lines[1].text;
  const html = await renderToString(createSSRApp(LineReview, { modelValue: [], lines, speakers, source }));
  const visible = html.replace(/<[^>]*>/g, '').replace(/\s/g, '');
  expect(visible).toContain('已修改1');
  expect(html).toMatch(/<del[^>]*>快步<\/del>/);
  expect(html).toMatch(/<ins[^>]*>缓缓<\/ins>/);
  expect(visible).toContain('原文' + originalText);
  expect(visible).toContain('修改后' + spokenText);
  for (const label of ['原文', '修改后', '恢复原句', '天亮了。']) expect(visible.split(label)).toHaveLength(2);
});

it('台词校对可单句或批量删除，保留原稿和相同台词的其他位置，禁止删光并允许撤销', async () => {
  const pinia = createPinia();
  useStudioStore(pinia);
  const episode = { ...drama.episodes[0], script: '走。走。等。' };
  const { session, selected, handleDelete, handleUndo } = useEpisodeStudio({ drama, episode });
  session.stage = 'review';
  session.lines = [0, 2, 4].map((start) => ({
    start,
    text: episode.script.slice(start, start + 2),
    speaker: narrator,
  }));
  const render = () =>
    renderToString(
      createSSRApp(LineReview, { modelValue: selected.value, lines: session.lines, speakers, source: episode.script })
    );
  const single = await render();
  expect(single).toContain('删除第2句台词');
  expect(single).not.toContain('删除所选');
  handleDelete([2]);
  expect(session.lines.map((item) => item.start)).toEqual([0, 4]);
  handleUndo();
  expect(session.lines.map((item) => item.start)).toEqual([0, 2, 4]);
  selected.value = [4, 0, 2];
  expect(await render()).toContain('至少保留一句');
  for (const invalid of [selected.value, [], [2, 2], [0, 99]]) handleDelete(invalid);
  expect(session.lines).toHaveLength(3);
  selected.value = [4, 0];
  expect(await render()).toContain('删除所选');
  handleDelete(selected.value);
  expect(selected.value).toEqual([]);
  expect(session.lines.map((item) => item.start)).toEqual([2]);
  expect(await render()).toContain('至少保留一句台词');
  handleDelete([2]);
  handleUndo();
  expect(session.lines.map((item) => item.start)).toEqual([0, 2, 4]);
  expect(episode.script).toBe('走。走。等。');
});

it('桌面删除只提交原稿位置，不提前改写工作区，保存异常时禁止继续删除', async () => {
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  studio.isDesktop = true;
  const save = rs.spyOn(studio, 'saveReview').mockResolvedValue(false);
  const episode = { ...drama.episodes[0], script: '走。等。' };
  const { session, handleDelete } = useEpisodeStudio({ drama, episode });
  session.lines = [
    { start: 0, text: '走。', speaker: narrator },
    { start: 2, text: '等。', speaker: narrator },
  ];
  session.stage = 'cast';
  handleDelete([2]);
  expect(save).not.toHaveBeenCalled();
  session.stage = 'review';
  handleDelete([2]);
  expect(save).toHaveBeenCalledWith(drama.id, episode.id, { action: 'delete', starts: [2] });
  await nextTick();
  expect(session.lines).toHaveLength(2);
  session.reviewError = true;
  handleDelete([0]);
  expect(save).toHaveBeenCalledTimes(1);
});

it('已识别说话人的心声仍计入重点核对，能保留原判或把引导语拆给旁白', async () => {
  const pinia = createPinia();
  const episode = { ...drama.episodes[0], script: '心想，怎么回事？' };
  const session = useStudioStore(pinia).getSession(drama.id, episode.id);
  session.stage = 'review';
  const thought: ScriptLine = {
    start: 0,
    text: episode.script,
    speaker: 'lin',
    kind: 'thought',
    issue: '请核对分界',
  };
  session.lines = [thought];
  const html = await renderToString(createSSRApp(StudioDesk, { drama, episode }).use(pinia));
  for (const item of ['重点核对 1', '请核对分界', '保留原判', '拆开台词']) expect(html).toContain(item);
  expect(assignLines(session.lines, [0], 'lin')[0]).toMatchObject({
    kind: 'thought',
    speaker: 'lin',
    issue: undefined,
  });
  const split = splitLine(thought, 3, narrator, 'lin');
  expect(formatScript(getScriptRows(split, speakers))).toBe('旁白：心想，\n林远（心声）：怎么回事？');
});

const configureTextModel = (settings: ReturnType<typeof useSettingsStore>): void => {
  settings.snapshot.activeModelId = 'model';
  settings.snapshot.models = [
    {
      id: 'model',
      label: '当前模型',
      model: 'example-text',
      provider: 'custom',
      preset: false,
      baseUrl: 'https://text.example/v1',
      proxyMode: 'direct',
      customProxyUrl: '',
      hasKey: true,
      configured: true,
      effort: null,
      capability: { levels: [], defaultLevel: null },
    },
  ];
};

it('编导输入栏使用当前模型的思考档位，本地预览和无档位模型不显示选择器', async () => {
  const pinia = createPinia();
  const settings = useSettingsStore(pinia);
  configureTextModel(settings);
  const render = (local = true) =>
    renderToString(
      createSSRApp(StudioAgent, {
        local,
        source: true,
        intro: '原稿确认',
        guide: '',
        messages: [],
        selected: 0,
        busy: false,
      }).use(pinia)
    );
  expect(await render()).not.toContain('思考强度');
  const current = settings.snapshot.models[0];
  current.provider = 'deepseek';
  current.model = 'deepseek-flash';
  current.capability = getThinkingCapability(current.provider, current.model);
  const html = await render();
  expect(html).toContain('默认思考');
  expect(html).toContain('模型默认（参考档位：高）');
  expect(html).toMatch(/type="range"[^>]*max="3"[^>]*value="2"/);
  current.effort = 'max';
  expect(await render()).toContain('思考强度，最高');
  expect(await render(false)).not.toContain('思考强度');
  current.hasKey = false;
  expect(await render()).not.toContain('思考强度');
});

it('进入单集前只提取本集一次，重复进入复用建议，确认后不再发送', async () => {
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  const settings = useSettingsStore(pinia);
  studio.isDesktop = true;
  const episode = { ...drama.episodes[0], script: '广告\n剧情。' };
  studio.dramas = [{ ...drama, episodes: [episode] }];
  const extraction = useSourceExtractionStore(pinia);
  const session = studio.getSession(drama.id, episode.id);
  let resolveReview!: (indices: number[]) => void;
  const result = new Promise<number[]>((resolve) => {
    resolveReview = resolve;
  });
  const review = rs.spyOn(studio, 'reviewManuscript').mockReturnValue(result);
  const prepare = () => extraction.prepare(drama.id, episode.id);
  await prepare();
  expect(review).not.toHaveBeenCalled();
  configureTextModel(settings);

  session.stage = 'review';
  await prepare();
  expect(review).not.toHaveBeenCalled();
  session.stage = 'source';
  const first = prepare();
  const second = prepare();
  expect(session.extraction).toBe('pending');
  expect(review).toHaveBeenCalledTimes(1);
  expect(review.mock.calls[0][0]).toEqual({
    id: drama.id,
    episodeId: episode.id,
    director: { modelId: 'model', baseUrl: 'https://text.example/v1', model: 'example-text' },
  });
  resolveReview([0]);
  await Promise.all([first, second]);
  expect(session.extraction).toEqual([0]);
  await prepare();
  expect(episode.script).toBe('广告\n剧情。');
  expect(session.stage).toBe('source');
  extraction.confirm(drama.id, episode.id);
  await prepare();
  expect(session.extraction).toBe('confirmed');
  expect(review).toHaveBeenCalledTimes(1);
});

it('提取失败保留原稿不重发，主动重试期间改稿会丢弃旧建议', async () => {
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  const settings = useSettingsStore(pinia);
  configureTextModel(settings);

  studio.isDesktop = true;
  const episode = { ...drama.episodes[0], script: '广告\n剧情。' };
  studio.dramas = [{ ...drama, episodes: [episode] }];
  const extraction = useSourceExtractionStore(pinia);
  const session = studio.getSession(drama.id, episode.id);
  let resolveReview!: (indices: number[]) => void;
  const result = new Promise<number[]>((resolve) => {
    resolveReview = resolve;
  });
  const review = rs
    .spyOn(studio, 'reviewManuscript')
    .mockRejectedValueOnce(new Error('timeout'))
    .mockReturnValueOnce(result);
  await extraction.prepare(drama.id, episode.id);
  await extraction.prepare(drama.id, episode.id);
  expect(review).toHaveBeenCalledTimes(1);
  expect(session.extraction).toBe('failed');
  expect(episode.script).toBe('广告\n剧情。');
  const pending = extraction.prepare(drama.id, episode.id, true);
  studio.dramas = [{ ...drama, episodes: [{ ...episode, script: '新稿' }] }];
  resolveReview([0]);
  await pending;
  expect(session.extraction).toBe('confirmed');
  expect(review).toHaveBeenCalledTimes(2);
});

it('未配置模型只能前往设置，确认前展示目标、发送范围和两次请求的费用提示', async () => {
  const pinia = createPinia();
  const settings = useSettingsStore(pinia);
  const render = (again = false) => renderToString(createSSRApp(AnalysisSubmit, { disabled: false, again }).use(pinia));
  const empty = await render();
  expect(empty).toContain('管理模型');
  expect(empty).not.toContain('确认并分析原稿');
  configureTextModel(settings);
  const ready = await render();
  for (const item of [
    'example-text',
    'text.example',
    '本集原稿分段发送，附前后文和本剧角色资料',
    '同时发起分析和独立复核',
    '两次请求均可能计费',
    '不生成音频',
    '确认并分析原稿',
  ]) {
    expect(ready).toContain(item);
  }
  const again = await render(true);
  expect(again).toContain('替换当前剧本及校对结果');
  expect(again).toContain('确认重新分析');
});

it('制作时只展示正在分析的原稿片段，分析与独立复核可分别完成', async () => {
  const task: EpisodeTask = {
    mode: 'prepare',
    dramaId: drama.id,
    episodeId: drama.episodes[0].id,
    status: 'running',
    directed: true,
    progress: 31,
    lineCount: 56,
    activity: { start: 4, end: 8, analyzed: false, reviewed: true, since: Date.now() },
  };
  const render = () =>
    renderToString(
      createSSRApp(StudioProgress, { task, title: '开篇', count: 12, source: '先前原稿新的一段后续原稿' }).use(
        createPinia()
      )
    );
  const html = await render();
  for (const text of [
    '本段用时',
    '新的一段',
    '已复核 56 句',
    '31%',
    '识别旁白与对白',
    '独立复核说话人',
    '已完成',
    '进行中',
  ])
    expect(html).toContain(text);
  expect(html).not.toMatch(/先前原稿|后续原稿/);
  task.status = 'paused';
  expect(await render()).not.toMatch(/本段用时|新的一段|正在读稿/);
});
it('编导只显示已复核的句数，区分模型答复、标注格式和原稿编号错误', async () => {
  const task: EpisodeTask = {
    dramaId: drama.id,
    episodeId: drama.episodes[0].id,
    mode: 'prepare',
    status: 'running',
    directed: true,
    progress: 0,
    lineCount: 0,
  };
  const render = () =>
    renderToString(createSSRApp(StudioProgress, { task, title: '开篇', count: 120 }).use(createPinia()));
  const first = await render();
  expect(first).toContain('分析与复核中');
  expect(first).toContain('原稿 120 字');
  expect(first).not.toContain('已复核 0 句');
  task.progress = 86;
  task.lineCount = 12;
  const running = await render();
  expect(running).toContain('已复核 12 句');
  expect(running).toContain('已提交的请求仍可能计费');
  task.status = 'failed';
  for (const [reason, message] of [
    ['DIRECTOR_RESPONSE', '内容不完整或格式无效'],
    ['DIRECTOR_FORMAT', '台词标注格式有误'],
    ['DIRECTOR_COVERAGE', '标注编号与原稿不符'],
  ]) {
    task.reason = reason;
    const failed = await render();
    for (const text of [message, '86%', '已复核 12 句', '重试', '未完成的片段', '再次计费'])
      expect(failed).toContain(text);
  }
});

it('后台中断后提醒重发费用，模型变更时必须取消并重新确认', async () => {
  const task: EpisodeTask = {
    dramaId: drama.id,
    episodeId: drama.episodes[0].id,
    mode: 'prepare',
    status: 'paused',
    directed: true,
    progress: 30,
    lineCount: 3,
    reason: 'DIRECTOR_INTERRUPTED',
  };
  const render = () =>
    renderToString(createSSRApp(StudioProgress, { task, title: '开篇', count: 12 }).use(createPinia()));
  const paused = await render();
  expect(paused).toContain('分析已中断');
  expect(paused).toContain('已复核 3 句');
  expect(paused).toContain('再次计费');
  expect(paused).not.toContain('本地演示');
  task.status = 'blocked';
  task.reason = 'DIRECTOR_CHANGED';
  const blocked = await render();
  expect(blocked).toContain('取消任务后重新分析');
  expect(blocked).not.toContain('重试');
});

it('拆开一句不破坏原文顺序，边界和表情中间不能拆开', () => {
  const line = { start: 10, text: '雨停了。🌙走吧。', speaker: narrator };
  const parts = splitLine(line, 4, narrator, 'lin');
  expect(parts.map((item) => item.text).join('')).toBe(line.text);
  expect(parts[1].start).toBe(14);
  for (const offset of [0, 5, line.text.length]) expect(splitLine(line, offset, narrator, 'lin')).toEqual([]);
});

it('相同台词分开保存，互换两位有效角色或者换声后原确认失效', () => {
  const lines = analyzeScript('“你好。”\n“你好。”\n“你好。”', speakers);
  const assigned = assignLines(assignLines(lines, [0, lines[2].start], 'lin'), [lines[1].start], 'shen');
  const swapped = assignLines(assignLines(assigned, [0], 'shen'), [lines[1].start], 'lin');
  expect(swapped.map((line) => line.speaker)).toEqual(['shen', 'lin', 'lin']);
  expect(lines.every((line) => !line.speaker)).toBe(true);
  expect(voiceSnapshot(assigned, speakers)).not.toBe(voiceSnapshot(swapped, speakers));
  expect(voiceSnapshot(assigned, speakers)).not.toBe(
    voiceSnapshot(
      assigned,
      speakers.map((role) => ({ ...role, voiceId: 'new' }))
    )
  );
});

it('同一作品按单集恢复进度，不同作品隔离，删除后清理会话', () => {
  const studio = useStudioStore(createPinia());
  studio.getSession('a', '1').stage = 'review';
  expect(studio.getSession('a', '1').stage).toBe('review');
  expect(studio.getSession('a', '2').stage).toBe('source');
  expect(studio.getSession('b', '1').stage).toBe('source');
  studio.removeDrama('a');
  expect(studio.getSession('a', '1').stage).toBe('source');
});

it('确认台词归属后直接进入音频制作，制作确认覆盖全稿且不自动执行', async () => {
  const pinia = createPinia();
  useStudioStore(pinia).voices = previewVoices;
  const app = createSSRApp({
    setup() {
      const episode = drama.episodes[0];
      const {
        session,
        handleNext,
        confirming,
        busy,
        speakers: cast,
      } = useEpisodeStudio({
        drama: { ...drama, narratorVoiceId: 'yanzhou' },
        episode,
      });
      session.stage = 'review';
      const lines = analyzeScript(episode.script!, cast.value);
      session.lines = assignLines(lines, [lines[1].start], 'shen');
      handleNext();
      expect(session.stage).toBe('produce');
      expect(confirming.value).toBe(false);
      handleNext();
      expect(confirming.value).toBe(true);
      expect(busy.value).toBeUndefined();
      return () =>
        h(ProductionPreview, { modelValue: confirming.value, drama, episode, session, speakers: cast.value });
    },
  }).use(pinia);
  const html = await renderToString(app);
  expect(html).toContain('确认音频制作');
  expect(html).toContain('完整演绎稿 · 14 句');
  expect(html).toContain('车里的钟，忽然停在了十一点十七分。');
  expect(html).not.toMatch(/试制|开头片段|¥0\.00/);
});

afterEach(() => {
  rs.useRealTimers();
});

it('准备任务只进入选角，暂停可恢复，重复点击与清除记录不改变本集阶段', () => {
  rs.useFakeTimers();
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  const jobs = useStudioTasksStore(pinia);
  const episode = drama.episodes[0];
  const session = studio.getSession(drama.id, episode.id);
  expect(episodeAction(session.stage)).toBe('制作剧本');
  studio.startTask(drama, episode);
  studio.startTask(drama, episode);
  expect(jobs.tasks).toHaveLength(1);
  const task = jobs.tasks[0];
  expect(episodeAction(session.stage, task)).toBe('查看进度');
  rs.advanceTimersByTime(600);
  jobs.togglePause(task);
  const progress = task.progress;
  rs.advanceTimersByTime(12000);
  expect(task.progress).toBe(progress);
  jobs.togglePause(task);
  rs.advanceTimersByTime(12000);
  expect(jobs.activeFor(drama.id, episode.id)).toBeUndefined();
  expect(episodeAction(session.stage, task)).toBe('角色配音');
  jobs.clearCompleted();
  expect(jobs.tasks).toHaveLength(0);
  expect(studio.stageFor(drama.id, episode.id)).toBe('cast');
});

it('跳集制作独立结算。换声使后台录制失效，删除作品清理未完成任务', async () => {
  rs.useFakeTimers();
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  const jobs = useStudioTasksStore(pinia);
  const book = { ...drama, narratorVoiceId: 'yanzhou' };
  studio.voices = previewVoices;
  const episode = book.episodes[3];
  const session = studio.getSession(book.id, episode.id);
  session.stage = 'produce';
  session.lines = [{ start: 0, text: '夜深了。', speaker: narrator }];
  session.voiceSnapshot = voiceSnapshot(session.lines, studioSpeakers(book));
  studio.startTask(book, episode);
  await nextTick();
  rs.advanceTimersByTime(12000);
  expect(studio.stageFor(book.id, book.episodes[0].id)).toBe('source');
  expect(studio.stageFor(book.id, episode.id)).toBe('done');
  jobs.clearCompleted();
  expect(episodeAction(session.stage)).toBe('继续制作');
  session.stage = 'produce';
  studio.startTask(book, episode);
  studio.updateDrama({ ...book, narratorVoiceId: 'jiangchuan' });
  await nextTick();
  rs.advanceTimersByTime(12000);
  expect(jobs.tasks).toHaveLength(0);
  expect(session.stage).toBe('review');
  studio.startTask(book, book.episodes[0]);
  studio.removeDrama(book.id);
  rs.advanceTimersByTime(12000);
  expect(jobs.tasks).toHaveLength(0);
  expect(studio.stageFor(book.id, episode.id)).toBe('source');
});

it('剧本分析逐集排队，暂停让位，恢复排到队尾，取消排队不会写入剧本', () => {
  rs.useFakeTimers();
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  const jobs = useStudioTasksStore(pinia);
  const [first, second, third] = drama.episodes;
  const text = '天快亮了。\r\n林远说：“走吧。”\n“还有谁？”\n'.repeat(480);
  studio.startTask(drama, { ...first, script: text });
  studio.startTask(drama, { ...second, script: '第二集原稿。' });
  studio.startTask(drama, { ...third, script: '第三集原稿。' });
  const [one, two, three] = jobs.tasks;
  rs.advanceTimersByTime(800);
  expect(one.lineCount).toBeGreaterThan(0);
  expect(two.progress).toBe(0);
  expect(episodeAction('source', two)).toBe('查看排队');
  expect(studio.getSession(drama.id, first.id).lines).toHaveLength(0);
  jobs.togglePause(one);
  expect(two.status).toBe('running');
  jobs.togglePause(one);
  expect(one.status).toBe('queued');
  jobs.remove(three);
  rs.advanceTimersByTime(8000);
  expect(two.status).toBe('done');
  expect(jobs.notice).toBe(two);
  expect(one.status).toBe('running');
  expect(studio.stageFor(drama.id, third.id)).toBe('source');
  rs.advanceTimersByTime(8000);
  expect(jobs.notice).toBe(one);
  expect(studio.getSession(drama.id, first.id).lines).toEqual(analyzeScript(text, speakers));
  expect(jobs.activeFor(drama.id, first.id)).toBeUndefined();
});

it('音频制作与剧本分析能同时运行，取消当前分析立即放行下一集', () => {
  rs.useFakeTimers();
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  const jobs = useStudioTasksStore(pinia);
  const [first, second, third] = drama.episodes;
  studio.getSession(drama.id, first.id).stage = 'produce';
  studio.startTask(drama, first);
  studio.startTask(drama, { ...second, script: '第一句。' });
  studio.startTask(drama, { ...third, script: '第二句。' });
  const [record, prepare, waiting] = jobs.tasks;
  rs.advanceTimersByTime(1200);
  expect(record.progress).toBeGreaterThan(0);
  expect(prepare.progress).toBeGreaterThan(0);
  expect(waiting.status).toBe('queued');
  jobs.remove(prepare);
  expect(waiting.status).toBe('running');
  rs.advanceTimersByTime(12000);
  expect(studio.stageFor(drama.id, first.id)).toBe('done');
  expect(studio.stageFor(drama.id, second.id)).toBe('source');
  expect(studio.stageFor(drama.id, third.id)).toBe('cast');
});
