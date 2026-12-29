import { expect, it } from '@rstest/core';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import BaseButton from '@/components/base/base-button/index.vue';
import BaseCrystalLoading from '@/components/base/base-crystal-loading/index.vue';
import BaseInput from '@/components/base/base-input/index.vue';
import BaseRenderButton from '@/components/base/base-render-button/index.vue';
import BaseSegmented from '@/components/base/base-segmented/index.vue';
import BaseSparkLoading from '@/components/base/base-spark-loading/index.vue';
import BaseSwitch from '@/components/base/base-switch/index.vue';

it('按钮默认不提交表单，加载中保留文本并阻止重复操作', async () => {
  const html = await renderToString(createSSRApp({ render: () => h(BaseButton, { loading: true }, () => '保存') }));
  expect(html).toContain('type="button"');
  expect(html).toContain('disabled');
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('保存');
});

it('输入框将标签和校验信息关联到原生输入，只有可编辑内容提供清空操作', async () => {
  const render = (readonly: boolean) =>
    renderToString(
      createSSRApp(BaseInput, { modelValue: '第一集', clearable: true, readonly, id: 'title', error: '名称重复' })
    );
  const html = await render(false);
  const errorId = html.match(/aria-errormessage="([^"]+)"/)?.[1];
  expect(html).toMatch(/<input[^>]*id="title"/);
  expect(html).toContain('aria-invalid="true"');
  expect(errorId).toBeTruthy();
  expect(html).toContain(`id="${errorId}"`);
  expect(html).toContain('名称重复');
  expect(html).toContain('清空输入');
  expect(await render(true)).not.toContain('清空输入');
});

it('同一页面的分段控件各自独立，选中值和禁用状态由原生单选按钮表达', async () => {
  const options = [
    { value: 'a', label: '当前' },
    { value: 'b', label: '全部', disabled: true },
  ];
  const renderGroup = () => h(BaseSegmented, { modelValue: 'a', options });
  const html = await renderToString(createSSRApp({ render: () => [renderGroup(), renderGroup()] }));
  const names = Array.from(html.matchAll(/name="([^"]+)"/g), (match) => match[1]);
  expect(names).toHaveLength(4);
  expect(new Set(names).size).toBe(2);
  expect(html.match(/<input[^>]*checked/g)).toHaveLength(2);
  expect(html.match(/<input[^>]*disabled/g)).toHaveLength(2);
});

it('星光加载的图形与渐变按实例隔离，装饰用图标不重复播报', async () => {
  const html = await renderToString(
    createSSRApp({
      render: () => [h(BaseSparkLoading), h(BaseSparkLoading, { label: '', size: 36, duration: 1200 })],
    })
  );
  const ids = Array.from(html.matchAll(/id="([^"]+)"/g), (match) => match[1]);
  expect(new Set(ids).size).toBe(4);
  for (const id of ids) {
    expect(html.split(`#${id}`)).toHaveLength(3);
  }
  expect(html.match(/role="status"/g)).toHaveLength(1);
  expect(html).toContain('aria-label="加载中"');
  expect(html).toMatch(/<span[^>]*aria-hidden="true"/);
});

it('声波球在图形设备初始化前就能提供任务状态和尺寸', async () => {
  const html = await renderToString(createSSRApp(BaseCrystalLoading, { label: '正在混音', canvasSize: 180 }));
  expect(html).toContain('role="status"');
  expect(html).toContain('aria-label="正在混音"');
  expect(html).toContain('--canvas-size:180px');
});

it('渲染按钮在运行和完成时保留球体，进度通过操作名称提供', async () => {
  const render = (progress: number) => renderToString(createSSRApp(BaseRenderButton, { progress }));
  const active = await render(42.9);
  expect(active).toContain('aria-label="渲染音频 · 42%"');
  expect(active).toContain('<canvas');
  expect(active).not.toContain('<circle');
  expect(await render(100)).toContain('<canvas');
});

it('开关对辅助技术暴露当前状态', async () => {
  for (const modelValue of [true, false]) {
    const html = await renderToString(createSSRApp(BaseSwitch, { modelValue }));
    expect(html).toContain('role="switch"');
    expect(html).toContain(`aria-checked="${modelValue}"`);
  }
});
