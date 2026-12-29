import { expect, it } from '@rstest/core';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';

import AiPromptBar from '@/components/business/ai-prompt-bar/index.vue';
import type { AiPromptModel } from '@/types';

const model: AiPromptModel = {
  id: 'demo',
  provider: 'anthropic',
  name: 'Claude Opus',
  model: 'claude-opus-5-6',
  levels: ['low', 'medium', 'high'],
  effort: 'high',
};

const render = (props: Partial<InstanceType<typeof AiPromptBar>['$props']>) =>
  renderToString(
    createSSRApp(AiPromptBar, {
      modelValue: '雨声',
      label: '创作提示词',
      placeholder: '描述声音',
      models: [model],
      providerId: model.id,
      ...props,
    })
  );

it('空白草稿、缺失模型或未匹配的配置均不能发送', async () => {
  const disabled = /<button[^>]*disabled[^>]*aria-label="发送"/;
  expect(await render({})).not.toMatch(disabled);
  expect(await render({ modelValue: '  \n ' })).toMatch(disabled);
  expect(await render({ providerId: 'removed' })).toMatch(disabled);
  const empty = await render({ models: [] });
  expect(empty).toMatch(disabled);
  expect(empty).toContain('前往配置模型');
});

it('生成时可继续起草和停止，锁定当前模型与思考强度', async () => {
  const html = await render({ busy: true });
  expect(html).not.toMatch(/<textarea[^>]*disabled/);
  expect(html).toContain('aria-label="停止生成"');
  expect(html).not.toMatch(/<button[^>]*disabled[^>]*aria-label="停止生成"/);
  expect(html).toMatch(/<button[^>]*disabled[^>]*aria-label="聊天模型，Claude Opus"/);
  expect(html).toContain('claude-opus-5-6');
  expect(html.match(/class="effort-panel__particle"/g)).toHaveLength(28);
  expect(html).toMatch(/<button[^>]*disabled[^>]*aria-label="思考强度，高"/);
});

it('按模型能力展示滑杆、开关或隐藏入口，不沿用失效档位', async () => {
  expect(await render({})).toContain('type="range"');
  const toggle = await render({ models: [{ ...model, levels: ['off', 'on'] }] });
  expect(toggle).toContain('思考强度，模型默认');
  expect(toggle.match(/type="radio"/g)).toHaveLength(2);
  expect(await render({ models: [{ ...model, levels: [] }] })).not.toContain('思考强度');
});
