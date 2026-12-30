import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  readFileSync,
  existsSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openDatabase, saveWorkspace } from '../../dist/infrastructure/database/index.js';
import { WorkspaceManager } from '../../dist/modules/workspace/manager.js';
import { SettingsService } from '../../dist/modules/settings/service.js';
import { waveName, waveTarget, checkDelivery } from '../../dist/modules/workspace/export-path.js';

const yes = async () => true;
const noop = () => {};
const work = { kind: 'work', title: '迁移测试', cover: 'door' };
const setup = (t, notify = noop) => {
  // Windows 托管运行器的 TEMP 可能使用 8.3 短路径，与作品库一样按真实路径比较。
  const base = mkdtempSync(join(realpathSync.native(tmpdir()), 'sr-storage-'));
  const db = new DatabaseSync(join(base, 'settings.sqlite'));
  const original = join(base, 'media');
  const legacy = join(base, 'legacy');
  const target = join(base, '新工作区 测试');
  const service = new SettingsService(db, {}, original);
  const create = () => new WorkspaceManager(() => service, legacy, false, notify);
  const manager = create();
  t.after(async () => {
    await manager.close();
    db.close();
    rmSync(base, { recursive: true, force: true });
  });
  return { manager, create, service, base, legacy, original, target };
};

test('导出选址隔离受管目录及其链接，文件名兼容 Windows 设备名与中文长标题', async (t) => {
  const { manager, original, base } = setup(t);
  await manager.move(original, true, yes, noop);
  const source = manager.source();
  const title = waveName('第一部 / 第二集：' + '夜🌙'.repeat(72));
  assert.ok(Buffer.byteLength(title) <= 255);
  assert.ok(title.endsWith('.wav') && !title.includes('/'));
  assert.equal(waveName('CON'), '_CON.wav');
  const dir = join(base, '声音 资料');
  mkdirSync(dir);
  const selected = await waveTarget(join(dir, '雨夜'), source);
  assert.equal(selected, await waveTarget(join(dir, '雨夜.wav'), source));
  await assert.rejects(checkDelivery(selected));
  writeFileSync(selected, '已保存');
  await checkDelivery(selected);
  for (const name of ['NUL.wav', '附件:音频.wav', '音频.mp3', '.wav'])
    await assert.rejects(waveTarget(join(dir, name), source), /文件名/);
  const alias = join(base, '工作区别名');
  symlinkSync(source.directory, alias, 'junction');
  for (const root of [alias, source.root, source.directory])
    await assert.rejects(waveTarget(join(root, '文件.wav'), source), /工作目录以外/);
  await assert.rejects(
    manager.exportMaster(randomUUID(), async () => assert.fail('无成品不能选择位置')),
    /无法读取/
  );
  await assert.rejects(manager.revealExport(randomUUID()), /找不到/);
});

for (const choice of ['取消', '切换', '回滚']) {
  test('工作目录 · 确认期间完成的分析在' + choice + '后仍能读到同一份结果', { timeout: 10000 }, async (t) => {
    const done = Promise.withResolvers();
    const { manager, service, original, target } = setup(t, (state) => {
      if (state.tasks.some((row) => row.status === 'done')) done.resolve();
    });
    await manager.move(original, true, yes, noop);
    const { id, episodeIds } = await manager.request('save', { ...work, episode: { title: '开场', script: '你好。' } });
    const input = { dramaId: id, episodeId: episodeIds[0], sourceRev: 1, mode: 'prepare', operationId: randomUUID() };
    await manager.request('tasks', { action: 'start', input });
    if (choice === '回滚')
      t.mock.method(service, 'activateRoot', () => {
        throw new Error('提交失败');
      });
    let result;
    const move = manager.move(
      target,
      false,
      async () => {
        await done.promise;
        result = manager.request('tasks', { action: 'result', input });
        await assert.rejects(manager.request('tasks', { action: 'clear' }), /正在切换/);
        return choice !== '取消';
      },
      noop
    );
    if (choice === '回滚') await assert.rejects(move, /提交失败/);
    else await move;
    assert.equal(manager.source().root, choice === '切换' ? target : original);
    const lines = await result;
    assert.equal(lines.length, 1);
    assert.deepEqual(lines, (await manager.request('load')).dramas[0].episodes[0].preparation.lines);
  });
}

test('工作目录 · 首次选择、复制媒体及任务、重开、回收和恢复默认', async (t) => {
  const { manager, service, create, original, target } = setup(t);
  assert.equal(manager.source(), undefined);
  assert.equal(existsSync(original), false);
  await manager.move(original, true, yes, noop);
  const script = '“有人吗？”\n'.repeat(800);
  const { id, episodeIds } = await manager.request('save', {
    ...work,
    cover: { type: 'image/png', bytes: new TextEncoder().encode('cover').buffer },
    episode: { title: '开场', script },
  });
  const input = { dramaId: id, episodeId: episodeIds[0], sourceRev: 1, mode: 'prepare', operationId: randomUUID() };
  await manager.request('tasks', { action: 'start', input });
  for (const key of ['projects', 'voices', 'imports', 'cache', 'exports']) {
    mkdirSync(join(original, key));
    writeFileSync(join(original, key, '音频.wav'), Buffer.alloc(256 * 1024, 77));
  }
  writeFileSync(join(original, '保留.txt'), '用户文件');
  const stages = new Set();
  const moved = await manager.move(target, false, yes, (p) => stages.add(p.stage));
  assert.deepEqual([...stages], ['prepare', 'copy', 'verify', 'open']);
  assert.equal(service.read().workspaceDirectory, join(target, 'workspace'));
  assert.equal((await manager.request('load')).dramas[0].id, id);
  assert.equal((await manager.request('tasks', { action: 'list' })).tasks[0].episodeId, episodeIds[0]);
  assert.deepEqual(
    readFileSync(join(target, 'voices', '音频.wav')),
    readFileSync(join(original, 'voices', '音频.wav'))
  );
  assert.ok(existsSync(join(original, 'workspace', 'soundripple.sqlite')));
  const removed = [];
  await moved.recycle(async (path) => removed.push(path));
  assert.equal(removed.length, 6);
  assert.ok(!removed.includes(original));
  assert.ok(!removed.includes(join(original, '保留.txt')));
  await manager.close();
  const resumed = create();
  try {
    assert.equal((await resumed.request('load')).dramas[0].id, id);
    await resumed.move(original, true, yes, noop);
    assert.notEqual(service.read().workRoot, target);
    assert.equal((await resumed.request('load')).dramas[0].id, id);
    assert.equal(readFileSync(join(original, '保留.txt'), 'utf8'), '用户文件');
  } finally {
    await resumed.close();
  }
});

test('工作目录 · 损坏作品不可被覆盖，迁移阻断后原库仍可读，恢复后重新核对标识和内容', async (t) => {
  const { manager, original, target } = setup(t);
  await manager.move(original, true, yes, noop);
  const cover = { type: 'image/png', bytes: new TextEncoder().encode('图一').buffer };
  const { id } = await manager.request('save', { ...work, cover });
  const other = await manager.request('save', work);
  const folder = join(original, 'workspace', 'assets');
  const path = join(folder, readdirSync(folder)[0]);
  writeFileSync(path, '图二');
  const snapshot = await manager.request('load');
  assert.equal(snapshot.unavailable[0].id, id);
  assert.equal(snapshot.dramas[0].id, other.id);
  await assert.rejects(manager.request('save', { ...work, id }));
  await assert.rejects(manager.request('save', { kind: 'archive', id }));
  await assert.rejects(manager.move(target, false, yes, noop));
  assert.equal(manager.source().root, original);
  assert.equal((await manager.request('load')).unavailable[0].id, id);
  await manager.request('save', { ...work, id: other.id, title: '继续编辑' });
  const marker = join(original, 'workspace', '.soundripple-id');
  const identity = readFileSync(marker);
  writeFileSync(marker, 'other-volume');
  await assert.rejects(manager.request('load', { retry: id }));
  writeFileSync(marker, identity);
  writeFileSync(path, '图一');
  const recovered = await manager.request('load', { retry: id });
  assert.deepEqual(
    recovered.dramas.map((row) => row.id),
    [id]
  );
  assert.deepEqual(recovered.dramas[0].cover, cover);
  await manager.request('save', { ...work, cover, id, title: '重新打开' });
  await manager.move(target, false, yes, noop);
  assert.equal(manager.source().root, target);
  assert.deepEqual((await manager.request('load')).dramas.map((row) => row.dramaTitle).sort(), [
    '继续编辑',
    '重新打开',
  ]);
});

test('工作目录 · 旧版分离路径优先，取消和设置提交失败均可继续写入原库', async (t) => {
  const { manager, service, legacy, original, target } = setup(t);
  const db = openDatabase(legacy);
  const { id } = saveWorkspace(db, legacy, work);
  db.close();
  mkdirSync(original);
  assert.equal(manager.source().directory, legacy);
  await manager.request('load');
  assert.equal(await manager.move(target, false, async () => false, noop), null);
  const mock = t.mock.method(service, 'activateRoot', () => {
    throw new Error('提交失败');
  });
  await assert.rejects(manager.move(target, false, yes, noop), /提交失败/);
  mock.mock.restore();
  assert.deepEqual(readdirSync(target), []);
  assert.equal(manager.source().directory, legacy);
  assert.equal((await manager.request('load')).dramas[0].id, id);
  await manager.request('save', { ...work, id, title: '仍可编辑' });
  await manager.move(target, false, yes, noop);
  assert.equal((await manager.request('load')).dramas[0].id, id);
});

test('工作目录 · 拒绝覆盖、嵌套、链接和迁移期间的写入', async (t) => {
  const { manager, original, target, base } = setup(t);
  await manager.move(original, true, yes, noop);
  await assert.rejects(manager.move(join(original, 'nested'), false, yes, noop), /相互包含/);
  mkdirSync(target);
  writeFileSync(join(target, '笔记'), '仅保留');
  await assert.rejects(manager.move(target, false, yes, noop), /空文件夹/);
  assert.equal(readFileSync(join(target, '笔记'), 'utf8'), '仅保留');
  symlinkSync(target, join(original, 'projects'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(
    manager.move(
      join(base, 'new'),
      false,
      async () => {
        await assert.rejects(manager.request('save', work), /正在切换/);
        return true;
      },
      noop
    ),
    /子目录/
  );
  assert.equal(manager.source().root, original);
  await manager.request('save', work);
});

test('工作目录 · 旧副本变化拒绝回收，断盘不自动重建空库，重新接入可恢复', async (t) => {
  const { manager, create, original, target, base } = setup(t);
  await manager.move(original, true, yes, noop);
  await manager.request('save', work);
  const moved = await manager.move(target, false, yes, noop);
  const marker = join(target, 'workspace', '.soundripple-id');
  const identity = readFileSync(marker);
  writeFileSync(marker, 'other-volume');
  await assert.rejects(
    moved.recycle(() => assert.fail()),
    /变化/
  );
  writeFileSync(marker, identity);
  writeFileSync(join(original, 'workspace', 'new.txt'), 'changed');
  await assert.rejects(
    moved.recycle(() => assert.fail()),
    /变化/
  );
  await manager.close();
  const offline = join(base, 'offline');
  renameSync(target, offline);
  const resumed = create();
  try {
    await assert.rejects(resumed.request('load'));
    assert.equal(existsSync(target), false);
    renameSync(offline, target);
    assert.equal((await resumed.request('load')).dramas.length, 1);
  } finally {
    await resumed.close();
  }
});
