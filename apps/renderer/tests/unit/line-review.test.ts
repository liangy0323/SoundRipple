import { expect, it, rs } from '@rstest/core';
import { createSSRApp, h, nextTick, shallowRef } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { assignLines, narrator, splitLine } from '@/utils';
import type { ScriptLine } from '@/types';
import LineReview from '@/views/episode-studio/components/line-review/index.vue';
import { renderer, TestElement } from './voice-test-renderer';

// 测试宿主只代理 click。用相同事件顺序模拟浏览器已切换选项、父级仍在保存的瞬间。
rs.mock('@/components/base/base-select/index.vue', () => ({
  default: (props: {
    'aria-label': string;
    'onUpdate:modelValue': (name: string) => void;
    onChange?: (event: { target: { value: string; isConnected: boolean } }) => void;
  }) =>
    h('select', {
      'aria-label': props['aria-label'],
      onClick: (event: { target: { value: string; isConnected: boolean } }) => {
        props['onUpdate:modelValue'](event.target.value);
        props.onChange?.(event);
      },
    }),
}));

const speakers = [
  { id: narrator, name: '旁白', voiceId: 'cedar' },
  { id: 'song', name: '宋怀昭', voiceId: 'river' },
  { id: 'chen', name: '老陈', voiceId: 'pine' },
];

const renderReview = (lines: ScriptLine[]) =>
  renderToString(
    createSSRApp(LineReview, {
      modelValue: [],
      speakers,
      lines,
      source: lines.map((line) => line.text).join(''),
    })
  );

it('没有疑点文案的未署名台词仍默认进入重点核对，改派后恢复全部原文顺序', async () => {
  const lines: ScriptLine[] = [
    { start: 0, text: '铃响。', speaker: narrator },
    { start: 3, text: '喂？老陈？', speaker: '' },
    { start: 8, text: '我在。', speaker: 'chen' },
  ];
  const issues = await renderReview(lines);
  expect(issues).toContain('重点核对 1');
  expect(issues).toContain('请确认说话人');
  expect(issues).toMatch(/<mark[^>]*>喂？老陈？<\/mark>/);
  expect(issues).toContain('第2句说话人');
  expect(issues).not.toContain('第1句说话人');
  const all = await renderReview(assignLines(lines, [3], 'song'));
  expect(all).toContain('重点核对 0');
  expect(all).toMatch(/第1句说话人.*第2句说话人.*第3句说话人/s);
});

it('只清除当前句的候选与疑问，保留同一句中的心声类型和未选中的重复句', () => {
  const line: ScriptLine = {
    start: 0,
    text: '还要走吗？',
    speaker: '',
    kind: 'thought',
    candidate: '司机',
    candidateRev: 3,
    issue: '请确认',
  };
  const repeated = { ...line, start: line.text.length };
  const [first, second] = assignLines([line, repeated], [0], 'song');
  expect(first).toMatchObject({ checked: true, speaker: 'song', kind: 'thought' });
  expect(first.candidate).toBeUndefined();
  expect(first.candidateRev).toBeUndefined();
  expect(first.issue).toBeUndefined();
  expect(second).toBe(repeated);
});

it('逐句和批量选项在写入失败时复位，立即成功时显示新的说话人', async () => {
  rs.stubGlobal('document', new EventTarget());
  const lines = shallowRef<ScriptLine[]>([{ start: 0, text: '喂？老陈？', speaker: 'chen' }]);
  let accepted = false;
  const save = rs.fn((starts: number[], speaker: string) => {
    if (accepted) lines.value = assignLines(lines.value, starts, speaker);
  });
  const root = new TestElement('root');
  const app = renderer.createApp(() =>
    h(LineReview, { modelValue: [0], speakers, lines: lines.value, source: lines.value[0].text, onAssign: save })
  );
  const nodes = (node: TestElement): TestElement[] => [node, ...[...node.children].flatMap(nodes)];
  try {
    app.mount(root);
    const [batch, row] = nodes(root).filter((node) => node.tag === 'select');
    const choose = async (node: TestElement) => {
      const target = { isConnected: true, value: 'song' };
      Reflect.apply(node.onClick!, node, [{ target }]);
      await nextTick();
      return target.value;
    };
    expect(await choose(row)).toBe('chen');
    expect(await choose(batch)).toBe('');
    accepted = true;
    expect(await choose(row)).toBe('song');
    expect(save).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenCalledWith([0], 'song');
  } finally {
    app.unmount();
    rs.unstubAllGlobals();
  }
});

it('拆句保留引号排除范围和 CRLF，不能截断组合字符或只留下标点', () => {
  const text = '灯亮了。\r\n👩‍🚀走吧！';
  const end = 1 + text.length;
  const line: ScriptLine = {
    start: 1,
    text,
    speaker: 'song',
    kind: 'dialogue',
    excluded: [
      { start: 0, end: 1, reason: 'quote' },
      { start: end, end: end + 1, reason: 'quote' },
    ],
  };
  for (const offset of [5, 7, 8, 9, 10, text.length - 1, 2.5])
    expect(splitLine(line, offset, narrator, 'song')).toEqual([]);
  const [first, second] = splitLine(line, 6, narrator, 'song');
  expect(first).toMatchObject({ start: 1, text: '灯亮了。\r\n', kind: 'narration', excluded: [line.excluded![0]] });
  expect(second).toMatchObject({ start: 7, text: '👩‍🚀走吧！', kind: 'dialogue', excluded: [line.excluded![1]] });
  expect(first.text + second.text).toBe(text);
});
