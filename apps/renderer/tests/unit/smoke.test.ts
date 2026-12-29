import { expect, it } from '@rstest/core';
import { readFileSync } from 'node:fs';
import { THEME_BACKGROUND_COLORS } from '@soundripple/shared';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { renderPage } from './render-page';
import { createAppRouter } from '@/router';
import AppSidebar from '@/layouts/components/app-sidebar/index.vue';

const renderSidebar = async (path: string, props: Record<string, unknown>) => {
  const router = createAppRouter();
  const app = createSSRApp(AppSidebar, props).use(router);
  await router.push(path);
  return renderToString(app);
};

it('主窗口展示工作台，正式构建不带最近编辑示例', async () => {
  const html = await renderPage('/');
  expect(html).toContain('class="app-shell"');
  expect(html).toContain('class="app-titlebar"');
  expect(html).toContain('class="app-shell__body"');
  expect(html).toContain('class="app-sidebar__head"');
  expect(html).toContain('class="app-sidebar__logo"');
  expect(html).toContain('>SoundRipple</span>');
  expect(html).toContain('class="app-shell__workspace"');
  for (const label of ['快捷入口', '整本导入', '单集制作', '我的音色', '最近创作', '还没有作品', '工作室概况']) {
    expect(html).toContain(label);
  }
  expect(html).not.toContain('半间古屋');
});

it('侧栏默认选中工作台，没有编辑记录时隐藏最近编辑分组', async () => {
  const html = await renderSidebar('/', { isCollapsed: false });
  expect(html).toMatch(/<button[^>]*aria-label="工作台"[^>]*aria-current="page"/);
  expect(html).not.toContain('最近编辑');
  expect(html).toContain('创作工坊');
  expect(html).toContain('aria-label="有声剧"');
  expect(html).toContain('aria-label="我的音色"');
  expect(html).toContain('aria-label="设置"');
});

it('最近编辑按单集区分同一部作品，当前单集只有一个选中标记', async () => {
  const recentEpisodes = ['偏航', '归途'].map((episodeTitle, index) => ({
    id: String(index),
    dramaId: 'door',
    dramaTitle: '半间古屋',
    episodeTitle,
    cover: 'door' as const,
  }));
  const html = await renderSidebar('/drama/door/episode/1', { isCollapsed: false, recentEpisodes });
  expect(html).toContain('title="半间古屋 · 偏航"');
  expect(html).toMatch(/<button[^>]*title="半间古屋 · 归途"[^>]*aria-current="page"/);
  expect(html.match(/aria-current="page"/g)).toHaveLength(1);
});

it('作品工作区保留有声剧导航选中态', async () => {
  const html = await renderSidebar('/drama/paper', { isCollapsed: false });
  expect(html).toMatch(/<button[^>]*aria-label="有声剧"[^>]*aria-current="page"/);
});

it('侧栏收起时保留品牌替代文本和导航提示', async () => {
  const html = await renderSidebar('/', { isCollapsed: true });
  expect(html).toContain('app-sidebar--collapsed');
  expect(html).toContain('alt="SoundRipple"');
  expect(html).not.toContain('app-sidebar__brand-name');
  expect(html).toContain('title="工作台"');
  expect(html).toContain('title="设置"');
});

it('标题栏提供侧栏开关、临时主题切换和桌面窗口控制', async () => {
  const html = await renderPage('/');
  for (const label of ['收起侧栏', '切换到深色主题', '置顶', '最小化', '最大化', '关闭']) {
    expect(html).toContain(`aria-label="${label}"`);
  }
});

it('浅色与深色工作区均使用对应的原生窗口底色', () => {
  const css = readFileSync('src/assets/styles/modules/theme.scss', 'utf8');
  expect(css).toContain('--bg-canvas: var(--bg-workspace)');
  for (const mode of ['light', 'dark'] as const) {
    const block = css.split(`[data-theme='${mode}']`)[1]?.split('}')[0];
    expect(block).toContain(`--bg-workspace: ${THEME_BACKGROUND_COLORS[mode]};`);
    expect(block).toContain(`--bg-shell: ${mode === 'light' ? '#f6f6fc' : '#202226'};`);
  }
});
