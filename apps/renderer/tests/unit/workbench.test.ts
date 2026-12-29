import { expect, it } from '@rstest/core';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Workbench from '@/views/workbench/index.vue';
import { previewDramas } from '@/views/component-preview/workbench';
import { getRecentEpisodes } from '@/utils';
import type { Drama } from '@/types';

const draft: Drama = {
  ...previewDramas[0],
  id: 'another-work',
  dramaTitle: '试读本',
  episodeCount: 1,
  latest: { id: 'draft', episodeTitle: '第一集', script: '窗外下着雨。' },
};

const renderWorkbench = (current: string, dramas: readonly Drama[] = [...previewDramas, draft]) => {
  const recentEpisodes = getRecentEpisodes(dramas);
  return renderToString(createSSRApp(Workbench, { current, dramas, recentEpisodes, activity: {}, voiceCount: 0 }));
};

it('工作台按快捷入口、最近创作和工作室概况分组，新建作品入口保留在有声剧列表', async () => {
  const home = await renderWorkbench('home');
  const dramas = await renderWorkbench('dramas');
  expect(home).not.toContain('<h1');
  const headings = home.matchAll(/<header[^>]*class="workbench__section-head"[^>]*>\s*<h2[^>]*>(.*?)<\/h2>/g);
  expect([...headings].map((match) => match[1])).toEqual(['快捷入口', '最近创作', '工作室概况']);
  expect(home.match(/class="workbench__entry /g)).toHaveLength(3);
  expect(home.split('</header>')[0]).not.toContain('<button');
  expect(dramas.split('</header>')[0]).toContain('新建作品');
});

it('工作台只列出最近三集，每张封面对应一个独立的回听进度', async () => {
  const html = await renderWorkbench('home');
  expect(html.match(/class="recent-card"/g)).toHaveLength(3);
  expect(html).not.toMatch(/更多操作，|编辑名称与封面/);
  expect(html.match(/继续制作/g)).toHaveLength(3);
  expect(html).not.toContain('试读本');
  for (const item of previewDramas.slice(0, 3)) {
    expect(html).toContain('novel-cover--' + item.cover);
    expect(html).toContain('aria-label="' + item.dramaTitle + '回听进度"');
  }
});

it('有声剧列表按作品展示，有无成品和原稿都不渲染播放区', async () => {
  const html = await renderWorkbench('dramas');
  expect(html.match(/class="drama-card"/g)).toHaveLength(previewDramas.length + 1);
  expect(html).toContain('试读本');
  expect(html).toContain('共 0 集');
  expect(html).toContain('共 36 集 · 已完成 2 集');
  expect(html).not.toMatch(/recent-card|回听进度|尚未生成音频|<audio/);
});

it('同名作品分开显示，空列表不显示无效的搜索入口', async () => {
  const html = await renderWorkbench('dramas', [draft, { ...draft, id: 'other', latest: undefined, episodeCount: 0 }]);
  expect(html.match(/aria-label="查看作品，试读本"/g)).toHaveLength(2);
  expect(html.match(/class="drama-card__menu"/g)).toHaveLength(2);
  expect(html.match(/base-popover--menu/g)).toHaveLength(2);
  expect(html).toContain('编辑名称与封面');
  expect(html).toContain('删除作品');
  expect(html).toContain('本地文件不受影响');
  const empty = await renderWorkbench('dramas', []);
  expect(empty).toContain('还没有有声剧');
  expect(empty).not.toContain('搜索作品名称');
});

it('继续制作按单集标识恢复原稿', async () => {
  const html = await renderWorkbench('episode:draft');
  expect(html).toContain('试读本');
  expect(html).toContain('窗外下着雨。');
  expect(html).not.toContain('最近创作');
});
