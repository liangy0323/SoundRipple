import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia, disposePinia } from 'pinia';
import type { TaskTarget, WorkspaceDrama } from '@soundripple/shared';
import { useStudioStore, useStudioTasksStore } from '@/stores';

const lines = [{ start: 0, end: 3, speaker: '@narrator' }];
const pinia = () => {
  const instance = createPinia();
  return {
    studio: useStudioStore(instance),
    jobs: useStudioTasksStore(instance),
    dispose: () => disposePinia(instance),
  };
};

const setup = (sourceRev: number, target: Partial<TaskTarget> = {}) => {
  const work: WorkspaceDrama = {
    id: 'book',
    dramaTitle: '作品',
    cover: 'door',
    editedAt: Date.now(),
    characters: [],
    episodes: [{ id: 'e1', script: '第一集', title: '开篇', sourceRev: 2 }],
  };
  const other: WorkspaceDrama = {
    ...work,
    id: 'other',
    episodes: [{ ...work.episodes[0], id: 'e2', preparation: { lines, stage: 'review' } }],
  };
  const task = { id: 't', episodeId: 'e1', dramaId: 'book', status: 'done', mode: 'prepare', sourceRev, ...target };
  const state = { revision: 4, tasks: [task] };
  const tasks = {
    list: rs.fn(async () => state),
    start: rs.fn(async () => state),
    result: rs.fn(async () => lines),
    onChange: () => rs.fn(),
  };
  rs.stubGlobal('window', {
    electronAPI: {
      window: { setCloseGuard: rs.fn(), onCloseRequested: () => rs.fn() },
      workspace: { load: async () => ({ dramas: [work, other], voices: [], activity: {} }) },
      tasks,
    },
  });
  return { ...pinia(), tasks };
};

afterEach(() => {
  rs.unstubAllGlobals();
});

it('恢复时跳过旧稿、其他作品和其他阶段的完成记录，保留其余作品进度', async () => {
  for (const target of [{ sourceRev: 1 }, { dramaId: 'wrong' }, { mode: 'record' }] as const) {
    const { studio, tasks, jobs, dispose } = setup(2, target);
    await studio.initialize([], [], {});
    expect(tasks.result).not.toHaveBeenCalled();
    expect(studio.stageFor('book', 'e1')).toBe('source');
    expect(studio.stageFor('other', 'e2')).toBe('review');
    expect(jobs.error).toBe(false);
    dispose();
  }
});

it('读工作区后刚完成同版分析，仍能从任务队列补回结果', async () => {
  const { studio, tasks, dispose } = setup(2);
  await studio.initialize([], [], {});
  expect(tasks.result).toHaveBeenCalledTimes(1);
  expect(studio.stageFor('book', 'e1')).toBe('cast');
  expect(studio.getSession('book', 'e1').lines[0].text).toBe('第一集');
  dispose();
});

it('单集结果读取失败不挡启动，再次点击时即使任务已去重也能恢复', async () => {
  const { studio, tasks, jobs, dispose } = setup(2);
  tasks.result.mockRejectedValueOnce(new Error('结果暂不可读'));
  await studio.initialize([], [], {});
  expect(jobs.error).toBe(true);
  expect(studio.stageFor('other', 'e2')).toBe('review');
  expect(studio.stageFor('book', 'e1')).toBe('source');
  const work = studio.dramas[0];
  await studio.startTask(work, work.episodes[0]);
  expect(studio.stageFor('book', 'e1')).toBe('cast');
  expect(tasks.result).toHaveBeenCalledTimes(2);
  dispose();
});

it('任务列表异常只提示任务错误，已入库的工作稿正常恢复', async () => {
  const { studio, tasks, jobs, dispose } = setup(2);
  tasks.list.mockRejectedValueOnce(new Error('任务列表暂不可读'));
  await studio.initialize([], [], {});
  expect(jobs.error).toBe(true);
  expect(studio.dramas).toHaveLength(2);
  expect(studio.stageFor('other', 'e2')).toBe('review');
  dispose();
});
