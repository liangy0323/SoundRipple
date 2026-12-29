import { expect, it } from '@rstest/core';
import { createSSRApp, nextTick, shallowRef } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { idleVoiceWave, voiceWavePath } from '@/engine/voice-wave';
import VoiceLibrary from '@/views/voice-library/index.vue';
import CloneStudio from '@/views/voice-library/components/clone-studio/index.vue';
import VoiceTrial from '@/views/voice-library/components/voice-trial/index.vue';
import VoiceAvatar from '@/views/voice-library/components/voice-avatar/index.vue';
import { useVoiceLibrary } from '@/views/voice-library/composables/use-voice-library';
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

it('我的音色默认只展示系统音色，分类入口为系统音色和音色克隆', async () => {
  const html = await renderToString(createSSRApp(VoiceLibrary, { modelValue: [system, clone] }));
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
  const html = await renderToString(createSSRApp(CloneStudio));
  expect(html).toContain('麦克风录制');
  expect(html).toContain('上传音频');
  expect(html).toContain('检测麦克风');
  const next = html.match(/<button[^>]*>.*?<\/button>/gs)?.find((button) => button.includes('下一步'));
  expect(next).toContain('disabled');
  expect(html).not.toContain('保存音色');
  expect(html).not.toContain('仅试音一次');
});

it('试听验收初始不可保存，保留重新采集入口', async () => {
  const html = await renderToString(createSSRApp(VoiceTrial, { name: '店主', playingOriginal: false }));
  expect(html).toContain('重新采集');
  const save = html.match(/<button[^>]*>.*?<\/button>/gs)?.find((button) => button.includes('保存音色'));
  expect(save).toContain('disabled');
});
