import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { createSSRApp, h, nextTick } from 'vue';
import { renderToString } from 'vue/server-renderer';
import ProductionPreview from '@/views/episode-studio/components/production-preview/index.vue';
import { useEpisodeStudio } from '@/views/episode-studio/composables/use-episode-studio';
import { useStudioStore, useStudioTasksStore } from '@/stores';
import { analyzeScript, episodeAction, assignLines, splitLine, studioSpeakers, voiceSnapshot, narrator } from '@/utils';
import { previewDramas, previewVoices } from '@/views/component-preview/workbench';
import { renderPage } from './render-page';

const drama = previewDramas[0];
const speakers = studioSpeakers(drama);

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
      return () => h(ProductionPreview, { modelValue: confirming.value, session, speakers: cast.value });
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
