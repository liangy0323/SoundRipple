import { expect, it } from '@rstest/core';
import { readFileSync } from 'node:fs';
import { THEME_BACKGROUND_COLORS } from '@soundripple/shared';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';

import App from '@/App.vue';
import AppSidebar from '@/layouts/components/app-sidebar/index.vue';

it('主窗口展示标题栏和侧栏品牌，工作区保持空白', async () => {
  const html = await renderToString(createSSRApp(App));
  expect(html).toContain('class="app-shell"');
  expect(html).toContain('class="app-titlebar"');
  expect(html).toContain('class="app-shell__body"');
  expect(html).toContain('class="app-sidebar__head"');
  expect(html).toContain('class="app-sidebar__logo"');
  expect(html).toContain('>SoundRipple</span>');
  expect(html.replace(/<!--\[-->|<!--\]-->/g, '')).toMatch(/<main class="app-shell__workspace"[^>]*><\/main>/);
});

it('侧栏收起时只保留带有品牌替代文本的图标', async () => {
  const html = await renderToString(createSSRApp(AppSidebar, { isCollapsed: true }));
  expect(html).toContain('app-sidebar--collapsed');
  expect(html).toContain('alt="SoundRipple"');
  expect(html).not.toContain('app-sidebar__brand-name');
});

it('标题栏提供侧栏开关、临时主题切换和桌面窗口控制', async () => {
  const html = await renderToString(createSSRApp(App));
  for (const label of ['收起侧栏', '切换到浅色主题', '置顶', '最小化', '最大化', '关闭']) {
    expect(html).toContain(`aria-label="${label}"`);
  }
});

it('浅色与深色工作区均使用对应的原生窗口底色', () => {
  const css = readFileSync('src/assets/styles/modules/theme.scss', 'utf8');
  expect(css).toContain('--bg-canvas: var(--bg-workspace)');
  for (const mode of ['light', 'dark'] as const) {
    const block = css.split(`[data-theme='${mode}']`)[1]?.split('}')[0];
    expect(block).toContain(`--bg-workspace: ${THEME_BACKGROUND_COLORS[mode]};`);
    expect(block).toContain(`--bg-shell: ${mode === 'light' ? '#f6f6fc' : '#242424'};`);
  }
});
