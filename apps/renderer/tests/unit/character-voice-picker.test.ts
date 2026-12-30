import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { h, nextTick, ref, type SetupContext } from 'vue';
import VoicePickerDialog from '@/components/business/character-voice-picker/voice-picker-dialog.vue';
import VoicePreviewAvatar from '@/components/business/character-voice-picker/voice-preview-avatar.vue';
import VoicePreviewPlayer from '@/components/business/character-voice-picker/voice-preview-player.vue';
import { useVoicePreview } from '@/composables';
import { useStudioStore } from '@/stores';
import type { Voice } from '@/types';
import { renderer, TestElement } from './voice-test-renderer';

const system: Voice = {
  id: 'ark:demo',
  source: 'system',
  name: '清禾',
  age: '青年',
  gender: '女',
  style: '舒缓',
  hasSample: true,
};
const clone = (id: string, name: string, available = true): Voice => ({
  ...system,
  id,
  source: 'clone',
  name,
  clone: {
    ...system,
    id,
    name,
    stage: 'saved',
    sameAccount: true,
    busy: false,
    references: [],
    available,
    line: '既有样音',
  },
});

// 只替代浏览器的模态窗口，保留选声、播放、停止和挂载卸载逻辑。
rs.mock('@/components/base/base-dialog/index.vue', () => ({
  default: (_props: unknown, { slots }: SetupContext) => h('dialog', slots.default?.()),
}));

const nodes = (root: TestElement): TestElement[] => [root, ...[...root.children].flatMap(nodes)];
let unmount: (() => void) | undefined;

const mount = (voices: Voice[], id = '') => {
  let deliver!: () => void;
  const sample = new Promise<{ bytes: ArrayBuffer; type: string }>((resolve) => {
    deliver = () => resolve({ bytes: new ArrayBuffer(64), type: 'audio/wav' });
  });
  const media = rs.fn(() => sample);
  const controls = { setCloseGuard: rs.fn(), onCloseRequested: () => rs.fn() };
  rs.stubGlobal('window', { electronAPI: { voices: { media }, window: controls } });
  rs.stubGlobal('document', new EventTarget());
  rs.stubGlobal('cancelAnimationFrame', rs.fn());
  const root = new TestElement('root');
  const pinia = createPinia();
  const studio = useStudioStore(pinia);
  studio.voices = voices;
  const selected = ref(id);
  const open = ref(true);
  const unavailableId = ref<string>();
  const app = renderer
    .createApp(() =>
      h(VoicePickerDialog, {
        modelValue: selected.value,
        open: open.value,
        unavailableId: unavailableId.value,
        'onUpdate:modelValue': (value: string) => (selected.value = value),
        'onUpdate:open': (value: boolean) => (open.value = value),
      })
    )
    .use(pinia);
  app.mount(root);
  unmount = () => app.unmount();
  const row = (name: string) => {
    let select = nodes(root).find((node) => node.tag === 'strong' && node.text === name);
    while (select && select.tag !== 'button') select = select.parent ?? undefined;
    if (!select?.parent) throw new Error('未找到音色 ' + name);
    const [avatar] = [...select.parent.children].filter((node) => node.tag === 'button');
    return { avatar, select };
  };
  const players = () => nodes(root).filter((node) => node.tag === 'aside');
  return { studio, selected, open, row, players, media, sample, deliver, pinia, unavailableId };
};

afterEach(() => {
  unmount?.();
  unmount = undefined;
  rs.restoreAllMocks();
  rs.unstubAllGlobals();
});

it('点击系统音色头像只请求已有样音，点击名称才绑定并关闭，迟到的样音不会播放', async () => {
  const { selected, open, row, players, media, sample, deliver } = mount([system]);
  const create = rs.spyOn(URL, 'createObjectURL');
  const { avatar, select } = row(system.name);
  avatar.onClick?.();
  await nextTick();
  expect(media).toHaveBeenCalledWith(system.id, 'sample');
  expect(players()).toHaveLength(1);
  expect(open.value).toBe(true);
  expect(selected.value).toBe('');
  select.onClick?.();
  await nextTick();
  expect(selected.value).toBe(system.id);
  expect(open.value).toBe(false);
  expect(players()).toHaveLength(0);
  deliver();
  await sample;
  await nextTick();
  expect(create).not.toHaveBeenCalled();
});

it('试听已保存的克隆音色只读已有样音，目录撤销时停止，旧按钮不能覆盖当前选声', async () => {
  const bound = clone('clone:test', '掌柜');
  const other = clone('clone:other', '船长');
  const { studio, selected, open, row, players, media, deliver } = mount([bound, other], bound.id);
  const create = rs.spyOn(URL, 'createObjectURL');
  const revoke = rs.spyOn(URL, 'revokeObjectURL');
  const { avatar, select } = row(other.name);
  avatar.onClick?.();
  await nextTick();
  expect(media).toHaveBeenCalledWith(other.id, 'sample');
  deliver();
  await new Promise((resolve) => setImmediate(resolve));
  expect(create).toHaveBeenCalledTimes(1);
  expect(players()).toHaveLength(1);
  studio.voices = [bound, clone(other.id, other.name, false)];
  await nextTick();
  expect(players()).toHaveLength(0);
  expect(revoke).toHaveBeenCalledWith(create.mock.results[0].value);
  expect(() => row(other.name)).toThrow('未找到音色');
  select.onClick?.();
  expect(open.value).toBe(true);
  expect(selected.value).toBe(bound.id);
});

it('切换头像只保留一个播放器，重复点击停止，无样音仍可点名称选择', async () => {
  const other = { ...system, id: 'ark:second', name: '砚舟' };
  const silent = { ...system, id: 'ark:silent', name: '星野', hasSample: false };
  const { selected, row, players, media } = mount([system, other, silent]);
  row(system.name).avatar.onClick?.();
  await nextTick();
  const [first] = players();
  row(other.name).avatar.onClick?.();
  await nextTick();
  expect(players()).toHaveLength(1);
  expect(players()[0]).not.toBe(first);
  row(other.name).avatar.onClick?.();
  await nextTick();
  expect(players()).toHaveLength(0);
  expect(row(silent.name).avatar.disabled).toBe(true);
  row(silent.name).select.onClick?.();
  expect(selected.value).toBe(silent.id);
  expect(media).toHaveBeenCalledTimes(2);
});

it('本角色绑定的版本失效，目录仍有同一标识也不能再次绑定，其他候选仍可选', async () => {
  const other = { ...system, id: 'ark:other', name: '晚宁' };
  const { selected, open, row, players, unavailableId } = mount([system, other], system.id);
  const { avatar, select } = row(system.name);
  avatar.onClick?.();
  await nextTick();
  unavailableId.value = system.id;
  await nextTick();
  expect(players()).toHaveLength(0);
  expect(() => row(system.name)).toThrow('未找到音色');
  select.onClick?.();
  expect(open.value).toBe(true);
  row(other.name).select.onClick?.();
  expect(selected.value).toBe(other.id);
  expect(open.value).toBe(false);
});

it('多个角色共用音色时换头像从头播放，弹窗与角色列表始终只留一条试听', async () => {
  const { pinia, row, players, media } = mount([system]);
  const cast = new TestElement('root');
  const app = renderer
    .createApp({
      setup() {
        useVoicePreview();
        return () =>
          h('section', [
            h(VoicePreviewAvatar, { voice: system, label: '旁白' }),
            h(VoicePreviewAvatar, { voice: system, label: '宋怀昭' }),
            h(VoicePreviewPlayer),
          ]);
      },
    })
    .use(pinia);
  try {
    app.mount(cast);
    const [first, second] = nodes(cast).filter((node) => node.tag === 'button');
    const castPlayers = () => nodes(cast).filter((node) => node.tag === 'aside');
    first.onClick?.();
    await nextTick();
    const [original] = castPlayers();
    second.onClick?.();
    await nextTick();
    expect(castPlayers()).toHaveLength(1);
    expect(castPlayers()[0]).not.toBe(original);
    row(system.name).avatar.onClick?.();
    await nextTick();
    expect(castPlayers()).toHaveLength(0);
    expect(players()).toHaveLength(1);
    expect(media).toHaveBeenCalledTimes(3);
  } finally {
    app.unmount();
  }
});
