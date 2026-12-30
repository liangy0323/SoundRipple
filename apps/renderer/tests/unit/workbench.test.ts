import { expect, it, rs } from '@rstest/core';
import { createPinia, disposePinia } from 'pinia';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import type { UnavailableDrama, WorkspaceDrama, WorkspaceSnapshot } from '@soundripple/shared';
import CreationEntries from '@/components/business/creation-entries/index.vue';
import NovelCover from '@/components/business/novel-cover/index.vue';
import { createAppRouter } from '@/router';
import { useStudioStore } from '@/stores';
import { dominantColor } from '@/views/drama-workspace/components/drama-hero/cover-color';
import { renderPage } from './render-page';
import { previewDramas } from '@/views/component-preview/workbench';
import { getRecentEpisodes } from '@/utils';
import type { Drama } from '@/types';

const manuscript = { file: new File(['正文'], '原稿.txt'), text: '正文', headings: [], confirmed: false };

const draft: Drama = {
  ...previewDramas[0],
  id: 'another-work',
  dramaTitle: '试读本',
  latestId: 'draft',
  episodes: [{ id: 'draft', episodeTitle: '第一集', script: '窗外下着雨。' }],
};

const offline: UnavailableDrama = {
  id: 'offline',
  dramaTitle: '缺少附件的作品',
  issues: [{ key: 'a'.repeat(64), label: '原稿「旧作.txt」', reason: 'missing' }],
};

it('工作台保留异常作品计数，列表只提供附件检查，不提供删除或覆盖入口', async () => {
  const home = await renderPage('/', [], [], [offline]);
  expect(home).toContain('1 部作品需检查附件');
  expect(home).not.toContain('还没有作品');
  const html = await renderPage('/dramas', [draft], [], [offline]);
  expect(html).toContain('共 2 部');
  expect(html).toContain('检查作品附件，缺少附件的作品');
  expect(html).toContain('原稿「旧作.txt」缺失');
  expect(html).not.toContain('更多操作，缺少附件的作品');
  expect(html).toContain('查看作品，试读本');
});

it('附件重试失败继续保留标识，恢复后只加载目标会话，其他作品保持原样', async () => {
  const saved: WorkspaceDrama = {
    id: offline.id,
    dramaTitle: offline.dramaTitle,
    cover: 'door',
    editedAt: Date.now(),
    characters: [],
    episodes: [
      {
        id: 'episode',
        title: '开场',
        sourceRev: 2,
        script: '原稿',
        preparation: { stage: 'review', lines: [{ start: 0, end: 2, speaker: '@narrator' }] },
      },
    ],
  };
  const empty: WorkspaceSnapshot = { dramas: [], voices: [], activity: {}, unavailable: [offline] };
  const load = rs.fn(async (): Promise<WorkspaceSnapshot> => empty);
  load.mockResolvedValueOnce({
    ...empty,
    dramas: [
      { ...saved, id: draft.id, dramaTitle: draft.dramaTitle, episodes: [{ ...saved.episodes[0], id: 'draft' }] },
    ],
  });
  const pinia = createPinia();
  rs.stubGlobal('window', {
    electronAPI: { window: { setCloseGuard: rs.fn(), onCloseRequested: () => rs.fn() }, workspace: { load } },
  });
  try {
    const studio = useStudioStore(pinia);
    await studio.initialize();
    const original = studio.dramas[0];
    const session = studio.getSession(draft.id, 'draft');
    expect(await studio.retryDrama(offline.id)).toBe(false);
    expect(load).toHaveBeenLastCalledWith({ retry: offline.id });
    expect(studio.dramaCount).toBe(2);
    expect(studio.unavailableDramas).toEqual([offline]);
    load.mockResolvedValueOnce({ ...empty, dramas: [saved], unavailable: [] });
    expect(await studio.retryDrama(offline.id)).toBe(true);
    expect(studio.unavailableDramas).toEqual([]);
    expect(studio.dramaCount).toBe(2);
    expect(studio.stageFor(offline.id, 'episode')).toBe('review');
    expect(studio.getSession(draft.id, 'draft')).toBe(session);
    expect(studio.dramas.find((item) => item.id === draft.id)).toBe(original);
  } finally {
    disposePinia(pinia);
    rs.unstubAllGlobals();
  }
});

const renderWorkbench = async (path: string, dramas: readonly Drama[] = [...previewDramas, draft]) => {
  const html = await renderPage(path, dramas);
  // 只检查主工作区和弹窗，侧栏的最近编辑也可能包含同名剧集。
  return html.slice(html.indexOf('<main'));
};

it('工作台按快捷入口、最近创作和工作室概况分组，新建作品入口保留在有声剧列表', async () => {
  const home = await renderWorkbench('/');
  const dramas = await renderWorkbench('/dramas');
  expect(home).toContain('class="page-workspace"');
  expect(home).toContain('class="base-scrollbar"');
  expect(dramas).toContain('class="page page-drama-hub"');
  expect(dramas.replace(/<!--.*?-->/gs, '')).toMatch(
    /class="page__body"[^>]*>\s*<div[^>]*class="base-scrollbar"[^>]*>\s*<ul class="page-drama-hub__grid"/
  );
  expect(home).not.toContain('<h1');
  const headings = home.matchAll(/<header[^>]*class="page-workspace__section-head"[^>]*>\s*<h2[^>]*>(.*?)<\/h2>/g);
  expect([...headings].map((match) => match[1])).toEqual(['快捷入口', '最近创作', '工作室概况']);
  expect(home.match(/class="creation-entries__item /g)).toHaveLength(3);
  const shortcuts = home.slice(home.indexOf('快捷入口'), home.indexOf('最近创作'));
  expect([...shortcuts.matchAll(/<strong[^>]*>(.*?)<\/strong>/g)].map((match) => match[1])).toEqual([
    '新建有声剧',
    '克隆音色',
    '试音间',
  ]);
  expect(shortcuts).not.toMatch(/整本导入|单集制作|我的音色/);
  expect(home.split('</header>')[0]).not.toContain('<button');
  expect(dramas.split('</header>')[0]).toContain('新建作品');
});

it('工作台快捷入口可以切回三张静态场景图，作品内入口沿用原图', async () => {
  const renderEntries = (props = {}) => renderToString(createSSRApp(CreationEntries, props).use(createAppRouter()));
  const illustrated = await renderEntries({ illustrated: true });
  expect(illustrated.match(/class="shortcut-art\b/g)).toHaveLength(3);
  expect(illustrated).not.toContain('<img');
  const original = await renderEntries();
  expect(original.match(/<img/g)).toHaveLength(3);
  expect(original).not.toContain('shortcut-art');
  const inside = await renderEntries({ illustrated: true, inDrama: true });
  expect(inside.match(/<img/g)).toHaveLength(2);
  expect(inside).not.toContain('shortcut-art');
});

it('新建作品保留三张预设，自定义图片沿用原图内容并传给最近创作', async () => {
  const html = await renderWorkbench('/dramas');
  expect(html.match(/class="work-dialog__choice"/g)).toHaveLength(3);
  expect(html).toContain('上传封面');
  const cover = new Blob(['cover'], { type: 'image/webp' });
  const custom = await renderToString(createSSRApp(NovelCover, { title: draft.dramaTitle, cover }));
  expect(custom).toContain('src="blob:');
  expect(custom).not.toContain('<svg');
  expect(getRecentEpisodes([{ ...draft, cover }])[0]?.cover).toBe(cover);
});

it('工作台只列出最近三集，每张封面对应一个独立的回听进度', async () => {
  const html = await renderWorkbench('/');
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
  const html = await renderWorkbench('/dramas');
  expect(html.match(/class="drama-card"/g)).toHaveLength(previewDramas.length + 1);
  expect(html).toContain('试读本');
  expect(html).toContain('共 0 集');
  expect(html).toContain('共 36 集 · 已完成 2 集');
  expect(html).not.toMatch(/recent-card|回听进度|尚未生成音频|<audio/);
});

it('同名作品分开显示，空列表不显示无效的搜索入口', async () => {
  const html = await renderWorkbench('/dramas', [draft, { ...draft, id: 'other', latestId: undefined, episodes: [] }]);
  expect(html).not.toContain('作品概览');
  expect(html.match(/aria-label="查看作品，试读本"/g)).toHaveLength(2);
  expect(html.match(/class="drama-card__menu"/g)).toHaveLength(2);
  expect(html.match(/base-popover--menu/g)).toHaveLength(2);
  expect(html).toContain('编辑名称与封面');
  expect(html).toContain('删除作品');
  expect(html).toContain('本地文件不受影响');
  const empty = await renderWorkbench('/dramas', []);
  expect(empty).toContain('还没有有声剧');
  expect(empty).not.toContain('搜索作品名称');
});

it('空作品可以从两个入口开始，整本原稿待确认章节时不产生占位剧集', async () => {
  const empty = await renderWorkbench('/drama/paper');
  expect(empty).toContain('纸上的春天');
  expect(empty.match(/整本导入/g)).toHaveLength(1);
  expect(empty).toContain('导入原稿');
  expect(empty).not.toContain('导入 TXT 原稿');
  expect(empty).toContain('添加单集');
  expect(empty).toContain('粘贴或导入');
  expect(empty).toContain('角色管理');
  expect(empty).not.toContain('episode-list__row');
  const book = await renderWorkbench('/drama/book', [
    { ...draft, id: 'book', episodes: [], latestId: undefined, manuscript },
  ]);
  expect(book).toContain('待确认章节');
  expect(book).not.toContain('整本导入');
  expect(book).not.toContain('episode-list__row');
});

it('已有剧集的作品无论是否保留整本原稿，都只能追加单集', async () => {
  for (const work of [draft, { ...draft, manuscript }]) {
    const html = await renderWorkbench('/drama/another-work', [work]);
    expect(html).not.toContain('整本导入');
    expect(html).toContain('添加单集');
  }
});

it('头图按色相合并深浅相近的颜色，忽略透明背景并保留灰度封面', () => {
  const pixels = new Uint8ClampedArray([
    255, 255, 255, 255, 4, 80, 72, 255, 8, 160, 144, 255, 255, 0, 0, 255, 255, 0, 0, 0,
  ]);
  expect(dominantColor(pixels)).toBe('rgb(6 120 108)');
  expect(dominantColor(new Uint8ClampedArray([62, 62, 62, 255]))).toBe('rgb(62 62 62)');
  expect(dominantColor(new Uint8ClampedArray([255, 0, 0, 0]))).toBeUndefined();
});

it('进入作品按标识展示全部剧集，同名作品的剧集不会混入', async () => {
  const other = { ...draft, id: 'other', episodes: [{ id: 'extra', episodeTitle: '另一部的原稿' }] };
  const html = await renderWorkbench('/drama/another-work', [other, draft]);
  expect(html).toContain('第一集');
  expect(html).not.toContain('另一部的原稿');
  expect(html).toContain('窗外下着雨。');
  const series = await renderWorkbench('/drama/sunset');
  expect(series).toContain('drama-hero__resume');
  expect(series).toContain('那封信在抽屉里躺了七年');
  expect(series.match(/class="episode-list__row"/g)).toHaveLength(36);
  expect(series).toContain('第一集 · 最后一班车');
  expect(series).toMatch(/已完成[\s\S]*?继续制作/);
  expect(series).toMatch(/制作中[\s\S]*?校对台词/);
  expect(series).toMatch(/未开始[\s\S]*?制作剧本/);
  expect(series).not.toContain('待制作');
  expect(series).toContain('第三集 · 未寄出的信');
});

it('作品头图与剧集列表不展示失效入口，原稿摘录只使用首行', async () => {
  const html = await renderWorkbench('/drama/another-work', [
    { ...draft, latestId: 'removed', episodes: [{ ...draft.episodes[0], script: '这是开头。\n这是第二行。' }] },
  ]);
  expect(html).not.toContain('drama-hero__resume');
  expect(html).not.toContain('继续编辑');
  expect(html).toContain('这是开头。');
  expect(html).not.toContain('这是第二行。');
});

it('继续制作按单集标识恢复原稿', async () => {
  const first = await renderWorkbench('/drama/sunset/episode/sunset-1');
  expect(first).toContain('第一集 · 最后一班车');
  expect(first).not.toContain('第三集 · 未寄出的信');
  const html = await renderWorkbench('/drama/another-work/episode/draft');
  expect(html).toContain('试读本');
  expect(html).toContain('窗外下着雨。');
  expect(html).not.toContain('最近创作');
});

it('历史路由只在所属作品内查找单集，删除后保留返回列表的入口', async () => {
  const missing = await renderWorkbench('/drama/another-work/episode/sunset-1');
  expect(missing).toContain('找不到该剧集');
  expect(missing).not.toContain('id="episode-script"');
  const deleted = await renderWorkbench('/drama/another-work', []);
  expect(deleted).toContain('找不到该作品');
  expect(deleted).toContain('查看全部作品');
});
