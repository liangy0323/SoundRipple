import { expect, it } from '@rstest/core';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Workbench from '@/views/workbench/index.vue';
import { previewEpisodes } from '@/views/component-preview/workbench';

const episodes = [
  ...previewEpisodes,
  { id: 'draft', dramaTitle: '试读本', episodeTitle: '第一集', cover: 'door' as const, script: '窗外下着雨。' },
];

const renderWorkbench = (current: string) =>
  renderToString(createSSRApp(Workbench, { current, episodes, activity: {}, voiceCount: 0 }));

it('工作台只列出最近三集，每张封面对应一个独立的回听进度', async () => {
  const html = await renderWorkbench('home');
  expect(html.match(/class="recent-card"/g)).toHaveLength(3);
  expect(html).not.toContain('试读本');
  for (const item of previewEpisodes) {
    expect(html).toContain('novel-cover--' + item.cover);
    expect(html).toContain('aria-label="' + item.dramaTitle + '回听进度"');
  }
});

it('查看全部可找到尚未生成音频的作品，空音频不显示回听控件', async () => {
  const html = await renderWorkbench('dramas');
  expect(html).toContain('试读本');
  expect(html).toContain('尚未生成音频');
  expect(html).not.toContain('试读本回听进度');
});

it('继续制作按单集标识恢复原稿', async () => {
  const html = await renderWorkbench('episode:draft');
  expect(html).toContain('试读本');
  expect(html).toContain('窗外下着雨。');
  expect(html).not.toContain('最近创作');
});
