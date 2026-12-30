import { expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { createSSRApp, effectScope, h, nextTick, shallowRef } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { idleVoiceWave, voiceWavePath } from '@/engine/voice-wave';
import { renderPage } from './render-page';
import { findButton, renderer, TestElement } from './voice-test-renderer';
import CloneStudio from '@/views/voice-library/components/clone-studio/index.vue';
import VoiceTrial from '@/views/voice-library/components/voice-trial/index.vue';
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import { useVoiceLibrary } from '@/views/voice-library/composables/use-voice-library';
import { getVoiceFilterOptions, useVoiceRegistrations } from '@/composables';
import { useStudioStore } from '@/stores';
import type { CloneSummary, CloneCommand } from '@soundripple/shared';
import type { Voice } from '@/types';

const system: Voice = {
  id: 's',
  source: 'system',
  name: '清禾',
  age: '青年',
  gender: '女声',
  style: '温柔旁白',
};
const clone: Voice = { ...system, id: 'c', source: 'clone', name: '角色试音' };

it('选角按音色标识区分同名音色，排除演示条目，删除后不自动换声', () => {
  const studio = useStudioStore(createPinia());
  const sameName = { ...clone, name: system.name };
  studio.voices = [system, sameName, { ...clone, id: 'preview', preview: true }];
  expect(studio.availableVoices.get(system.id)).toBe(system);
  expect(studio.availableVoices.get(clone.id)).toBe(sameName);
  expect(studio.availableVoices.has('preview')).toBe(false);
  studio.voices = [system];
  expect(studio.availableVoices.has(clone.id)).toBe(false);
  expect(studio.availableVoices.get(system.id)).toBe(system);
});

it('我的音色默认只展示系统音色，分类入口为系统音色和音色克隆', async () => {
  const html = await renderPage('/voices', [], [system, clone]);
  expect(html.match(/role="tab"/g)).toHaveLength(2);
  expect(html).not.toContain('<h1');
  expect(html).toContain('voice-avatar--default');
  expect(html).toContain('系统音色');
  expect(html).toContain('音色克隆');
  expect(html).toContain('试听清禾');
  expect(html).not.toContain('角色试音');
});

it('头像地址为空时显示默认图标，有头像时保留原图', async () => {
  const renderAvatar = (src: string) => renderToString(createSSRApp(VoiceAvatar, { src }));
  expect(await renderAvatar('  ')).toContain('voice-avatar--default');
  expect(await renderAvatar('portrait.webp')).toContain('src="portrait.webp"');
});

it('头像声纹保持 60 根短线，预览随时间变化，本地试听响应频谱', () => {
  const quiet = voiceWavePath(1, new Uint8Array(512));
  const loud = voiceWavePath(1, new Uint8Array(512).fill(255));
  expect(quiet).not.toBe(loud);
  expect(voiceWavePath(1)).not.toBe(voiceWavePath(2));
  for (const path of [idleVoiceWave, voiceWavePath(1), quiet, loud]) {
    expect(path.match(/M/g)).toHaveLength(60);
    expect(path).not.toContain('NaN');
  }
});

it('选音筛选只展示实际标签，兼容火山和本地写法，保留新分类并忽略空值', () => {
  const voices = [
    system,
    { ...system, id: 'b', gender: '女', age: ' 青年 ' },
    { ...system, id: 'c', gender: '男', age: '新年龄段' },
    { ...system, id: 'd', gender: '  ', age: '' },
  ];
  expect(getVoiceFilterOptions(voices, 'age').map((item) => item.label)).toEqual(['全部年龄', '青年', '新年龄段']);
  expect(getVoiceFilterOptions(voices, 'gender').map((item) => item.label)).toEqual(['全部性别', '女', '男']);
  const library = useVoiceLibrary(shallowRef(voices));
  library.gender.value = '女';
  library.age.value = '青年';
  expect(library.rows.value.map((item) => item.id)).toEqual(['s', 'b']);
  library.reset();
  expect(library.rows.value).toHaveLength(4);
});

it('已同步音色按目录标签筛选，搜索支持官方 VoiceType', () => {
  const library = useVoiceLibrary(shallowRef([{ ...system, id: 'ark:zh_demo', age: '新标签', gender: '女' }, clone]));
  expect(library.ageOptions.value.map((item) => item.value)).toEqual(['all', '新标签']);
  expect(library.genderOptions.value.map((item) => item.value)).toEqual(['all', '女']);
  library.keyword.value = 'ZH_demo';
  expect(library.rows.value.map((item) => item.id)).toEqual(['ark:zh_demo']);
});

it('年龄、性别与描述联合筛选，切换页签时重置并保留原始计数', async () => {
  const library = useVoiceLibrary(shallowRef([system, clone, { ...system, id: 's2', gender: '男声' }]));
  library.age.value = '青年';
  library.gender.value = '女声';
  library.keyword.value = ' 旁白 ';
  expect(library.rows.value).toEqual([system]);
  expect(library.tabs.value.map((tab) => tab.count)).toEqual([2, 1]);
  library.keyword.value = '未匹配';
  expect(library.rows.value).toHaveLength(0);
  library.source.value = 'clone';
  await nextTick();
  expect(library.rows.value).toEqual([clone]);
});

it('同名音色按标识编辑，保留其他演示条目和系统音色', () => {
  const library = useVoiceLibrary(shallowRef([system, clone]));
  library.save({ ...clone, id: 'c2' });
  library.save({ ...clone, name: '新旁白' });
  expect(library.groups.value.clone.map((item) => item.name)).toEqual(['新旁白', '角色试音']);
  expect(library.groups.value.system).toEqual([system]);
});

it('克隆默认从麦克风预检开始，不能跳过采集直接入库', async () => {
  const html = await renderToString(createSSRApp(CloneStudio).use(createPinia()));
  expect(html).toContain('麦克风录制');
  expect(html).toContain('上传音频');
  expect(html).toContain('检测麦克风');
  const next = html.match(/<button[^>]*>.*?<\/button>/gs)?.find((button) => button.includes('下一步'));
  expect(next).toContain('disabled');
  expect(html).not.toContain('保存音色');
  expect(html).not.toContain('仅试音一次');
});

it('试听台词默认填好，生成前只显示生成入口', async () => {
  const html = await renderToString(createSSRApp(VoiceTrial));
  expect(html).toContain('重新采集');
  expect(html).toContain('你把表留在这里');
  expect(html).not.toContain('保存音色');
  const generate = html.match(/<button[^>]*>.*?<\/button>/gs)?.find((button) => button.includes('生成试听'));
  expect(generate).toBeDefined();
  expect(generate).not.toContain('disabled');
});

const processing: CloneSummary = {
  ...clone,
  stage: 'processing',
  sameAccount: true,
  busy: false,
  references: [],
  available: false,
  line: '',
};

it('新试听待核账或下载时保留旧试听的保存入口，禁止再次付费', async () => {
  const media = rs.fn(async () => ({ bytes: new ArrayBuffer(64), type: 'audio/wav' }));
  rs.stubGlobal('window', { electronAPI: { voices: { media } } });
  try {
    for (const stage of ['generating', 'download'] as const) {
      const record = { ...processing, stage, line: '旧试听台词', pendingLine: '新试听台词' };
      const html = await renderToString(createSSRApp(VoiceTrial, { record }).use(createPinia()));
      expect(html).toContain('旧试听台词');
      expect(html).toContain('新试听台词');
      expect(html).toContain(stage === 'download' ? '重试下载' : '核对账单');
      expect(html).toContain('保存上次试听');
      expect(html).not.toContain('重新生成');
      const pending = await renderToString(createSSRApp(VoiceTrial, { record: { ...record, pendingLine: undefined } }));
      expect(pending).not.toContain('保存上次试听');
      expect(pending).not.toContain('重新生成');
    }
    expect(media).toHaveBeenCalledTimes(2);
    expect(media).toHaveBeenCalledWith(processing.id, 'sample');
  } finally {
    rs.unstubAllGlobals();
  }
});

it('同句重新生成后播放器释放旧音频，保存按钮传回新试听版本', async () => {
  const record = shallowRef<CloneSummary>({ ...processing, stage: 'trial', line: '相同台词' });
  const media = async () => ({
    type: 'audio/wav',
    bytes: new TextEncoder().encode(record.value.trialRevision ? 'second' : 'first').buffer,
  });
  const controls = { setCloseGuard: rs.fn(), onCloseRequested: () => rs.fn() };
  rs.stubGlobal('window', { electronAPI: { voices: { media }, window: controls } });
  rs.stubGlobal('document', new EventTarget());
  rs.stubGlobal('cancelAnimationFrame', rs.fn());
  const create = rs.spyOn(URL, 'createObjectURL');
  const revoke = rs.spyOn(URL, 'revokeObjectURL');
  const onSave = rs.fn();
  const root = new TestElement('root');
  const app = renderer.createApp(() => h(VoiceTrial, { record: record.value, onSave })).use(createPinia());
  try {
    app.mount(root);
    await new Promise((resolve) => setImmediate(resolve));
    expect(await (create.mock.calls[0][0] as Blob).text()).toBe('first');
    record.value = { ...record.value, trialRevision: 2 };
    await new Promise((resolve) => setImmediate(resolve));
    expect(revoke).toHaveBeenCalledWith(create.mock.results[0].value);
    expect(await (create.mock.calls[1][0] as Blob).text()).toBe('second');
    findButton(root, '保存音色')?.onClick?.();
    expect(onSave).toHaveBeenCalledWith('相同台词', 2);
  } finally {
    app.unmount();
    rs.restoreAllMocks();
    rs.unstubAllGlobals();
  }
});

it('保存旧试听后仍可在编辑音色中核账', async () => {
  const record: CloneSummary = { ...processing, stage: 'saved', line: '旧试听台词', pendingLine: '新试听台词' };
  const html = await renderToString(
    createSSRApp(CloneStudio, { voice: { ...clone, clone: record } }).use(createPinia())
  );
  expect(html).toContain('新试听台词');
  expect(html).toContain('已核对账单');
  expect(html).not.toContain('生成试听');
});

it('保存回执丢失只回查本地状态，区分待保存与已保存，不重放付费操作', async () => {
  const calls: string[] = [];
  const trial: CloneSummary = { ...processing, stage: 'trial', line: '测试台词' };
  const request = async (command: CloneCommand) => {
    calls.push(command.action);
    if (command.action !== 'list') throw new Error('IPC interrupted');
    return { items: [{ ...trial }] };
  };
  const controls = { setCloseGuard: rs.fn(), onCloseRequested: () => rs.fn() };
  rs.stubGlobal('window', { electronAPI: { voices: { clone: request }, window: controls } });
  try {
    const studio = useStudioStore(createPinia());
    const accept: CloneCommand = { action: 'accept', id: trial.id, line: trial.line, confirmed: true };
    expect((await studio.cloneAction(accept)).error).toContain('试听已保留');
    expect(studio.availableVoices.has(trial.id)).toBe(false);
    trial.stage = 'saved';
    trial.available = true;
    const saved = await studio.cloneAction(accept);
    expect(saved.error).toBeUndefined();
    expect(saved.id).toBe(trial.id);
    expect(studio.availableVoices.has(trial.id)).toBe(true);
    expect(calls).toEqual(['accept', 'list', 'accept', 'list']);
    studio.$dispose();
  } finally {
    rs.unstubAllGlobals();
  }
});

it('注册停留在创建音色，正常等待时不提供手动核对或重新上传入口', async () => {
  const app = createSSRApp(CloneStudio, { voice: { ...clone, clone: processing } });
  const html = await renderToString(app.use(createPinia()));
  expect(html.match(/<li[^>]*aria-current="step"[^>]*>.*?<\/li>/s)?.[0]).toContain('创建音色');
  expect(html).toContain('正在注册');
  expect(html).toContain('后台继续');
  expect(html).not.toContain('核对注册状态');
  expect(html).not.toContain('放弃并重采');
});

it('macOS 重开窗口时只读回查尚未完成的试听，落盘后停止，不重复请求生成', async () => {
  rs.useFakeTimers();
  const scope = effectScope();
  try {
    const current: CloneSummary = { ...processing, busy: true, stage: 'generating' };
    const voices = shallowRef<readonly Voice[]>([{ ...clone, clone: current }]);
    const calls: CloneCommand[] = [];
    scope.run(() =>
      useVoiceRegistrations(voices, async (command) => {
        calls.push(command);
        const next: CloneSummary = calls.length === 1 ? current : { ...current, busy: false, stage: 'trial' };
        voices.value = [{ ...clone, clone: next }];
        return { items: [next] };
      })
    );
    await rs.advanceTimersByTimeAsync(30000);
    expect(calls).toEqual([{ action: 'list' }, { action: 'list' }]);
    expect(voices.value[0].clone?.stage).toBe('trial');
  } finally {
    scope.stop();
    rs.useRealTimers();
  }
});

it('长时间注册持续自动查询，连续三次失败才暂停，重试就绪后停止', async () => {
  rs.useFakeTimers();
  const scope = effectScope();
  try {
    const voices = shallowRef<readonly Voice[]>([{ ...clone, clone: processing }]);
    const calls: CloneCommand[] = [];
    let error = '';
    let item = processing;
    const registration = scope.run(() =>
      useVoiceRegistrations(voices, async (command) => {
        calls.push(command);
        voices.value = [{ ...clone, clone: item }];
        return { items: [item], error };
      })
    )!;
    await rs.advanceTimersByTimeAsync(120000);
    const count = calls.length;
    expect(count).toBeGreaterThan(12);
    error = '网络中断';
    await rs.advanceTimersByTimeAsync(30000);
    expect(registration.registrationIssues.size).toBe(0);
    await rs.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(count + 3);
    expect(calls.every((c) => c.action === 'check' && c.automatic && c.id === processing.id)).toBe(true);
    expect(registration.registrationIssues.get(processing.id)).toBe(error);
    error = '';
    item = { ...processing, stage: 'ready' };
    await registration.cloneAction({ action: 'check', id: item.id });
    await rs.advanceTimersByTimeAsync(30000);
    expect(calls).toHaveLength(count + 4);
    expect(registration.registrationIssues.size).toBe(0);
  } finally {
    scope.stop();
    rs.useRealTimers();
  }
});
