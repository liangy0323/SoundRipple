import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportWave } from '../../dist/infrastructure/audio/index.js';
import { waveHeader } from '../../dist/infrastructure/audio/wave.js';

const setup = (t) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'soundripple-export-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = join(root, '导出 目录');
  fs.mkdirSync(folder);
  const source = join(root, 'master');
  const target = join(folder, '第一集 · 测试.wav');
  const pcm = Buffer.alloc(1024 * 1024 + 8, 0x35);
  pcm.writeUInt32LE(0x12345678, pcm.length - 4);
  const raw = Buffer.concat([waveHeader(Buffer.from('0100020080bb000000ee020004001000', 'hex'), pcm.length), pcm]);
  fs.writeFileSync(source, raw);
  const controller = new AbortController();
  const assetId = createHash('sha256').update(raw).digest('hex');
  const run = (progress = () => {}, lrc) =>
    exportWave({ source, target, lrc, assetId, bytes: raw.length, signal: controller.signal, progress });
  return { root, folder, source, target, raw, controller, run };
};

const diskError = (code) => {
  throw Object.assign(new Error('内部路径不可透出'), { code });
};

test('WAV 导出保留头部和全部采样，外部副本可独立修改，进度单调且不提前报完成', async (t) => {
  const { source, target, folder, raw, run } = setup(t);
  const progress = [];
  await run((percent) => progress.push(percent));
  assert.ok(progress.length > 1 && progress.length <= 99 && progress.at(-1) < 100);
  assert.deepEqual(
    progress,
    [...new Set(progress)].sort((a, b) => a - b)
  );
  assert.deepEqual(fs.readdirSync(folder), ['第一集 · 测试.wav']);
  assert.deepEqual(fs.readFileSync(target), raw);
  fs.writeFileSync(target, '外部编辑');
  assert.deepEqual(fs.readFileSync(source), raw);
});

test('同名文件和写入中途才出现的同名文件都不会被替换', async (t) => {
  const { target, folder, run } = setup(t);
  await assert.rejects(
    run((percent) => {
      if (percent > 70 && !fs.existsSync(target)) fs.writeFileSync(target, '用户已有文件');
    }),
    { message: 'EXPORT_EXISTS' }
  );
  await assert.rejects(run(), { message: 'EXPORT_EXISTS' });
  assert.deepEqual(fs.readdirSync(folder), ['第一集 · 测试.wav']);
  assert.equal(fs.readFileSync(target, 'utf8'), '用户已有文件');
});

test('取消写入和发布前取消均清理临时文件，原成片保留', async (t) => {
  for (const threshold of [1, 95]) {
    const { source, folder, controller, raw, run } = setup(t);
    await assert.rejects(
      run((percent) => {
        if (percent >= threshold) controller.abort();
      }),
      { message: 'EXPORT_CANCELLED' }
    );
    assert.deepEqual(fs.readdirSync(folder), []);
    assert.deepEqual(fs.readFileSync(source), raw);
  }
});

test('源文件长度或摘要不符、源文件丢失时不发布，恢复原文件后可重试', async (t) => {
  const { source, folder, target, raw, run } = setup(t);
  fs.writeFileSync(source, raw.subarray(0, 1024));
  await assert.rejects(run(), { message: 'EXPORT_SOURCE' });
  fs.writeFileSync(source, Buffer.alloc(raw.length));
  await assert.rejects(run(), { message: 'EXPORT_SOURCE' });
  fs.unlinkSync(source);
  await assert.rejects(run(), { message: 'EXPORT_SOURCE' });
  assert.deepEqual(fs.readdirSync(folder), []);
  fs.writeFileSync(source, raw);
  await run();
  assert.deepEqual(fs.readFileSync(target), raw);
});

test('写盘后回读校验能拦截被修改的临时文件', async (t) => {
  const { folder, run } = setup(t);
  let changed = false;
  await assert.rejects(
    run(() => {
      if (changed) return;
      changed = true;
      const file = join(folder, fs.readdirSync(folder)[0]);
      fs.writeFileSync(file, '损坏', { flag: 'r+' });
    }),
    { message: 'EXPORT_SOURCE' }
  );
  assert.deepEqual(fs.readdirSync(folder), []);
});

test('临时文件被其他程序替换时不发布，也不删除替换后的文件', async (t) => {
  const { root, folder, target, run } = setup(t);
  let replacement;
  await assert.rejects(
    run((percent) => {
      if (percent < 95) return;
      replacement = join(folder, fs.readdirSync(folder)[0]);
      fs.renameSync(replacement, join(root, '已被移走的临时文件'));
      fs.writeFileSync(replacement, '其他程序的文件');
    }),
    { message: 'EXPORT_ACCESS' }
  );
  assert.equal(fs.readFileSync(replacement, 'utf8'), '其他程序的文件');
  assert.equal(fs.existsSync(target), false);
});

test('发布时磁盘空间不足或目录不可写，不泄露路径，不保留临时文件', async (t) => {
  const { folder, source, raw, run } = setup(t);
  for (const [code, message] of [
    ['ENOSPC', 'EXPORT_SPACE'],
    ['EACCES', 'EXPORT_ACCESS'],
  ]) {
    const link = t.mock.method(fs, 'linkSync', () => diskError(code));
    await assert.rejects(run(), { message });
    link.mock.restore();
    assert.deepEqual(fs.readdirSync(folder), []);
    assert.deepEqual(fs.readFileSync(source), raw);
  }
  await run();
});

test('无硬链接介质回退到独占写入，仍然校验成品、拒绝覆盖、支持取消', async (t) => {
  const { folder, target, raw, controller, run } = setup(t);
  t.mock.method(fs, 'linkSync', () => diskError('ENOTSUP'));
  await assert.rejects(
    run((percent) => {
      if (percent > 95) controller.abort();
    }),
    { message: 'EXPORT_CANCELLED' }
  );
  assert.deepEqual(fs.readdirSync(folder), []);
  const next = setup(t);
  await next.run();
  assert.deepEqual(fs.readFileSync(next.target), raw);
  await assert.rejects(next.run(), { message: 'EXPORT_EXISTS' });
  assert.equal(fs.existsSync(target), false);
});

test('导出前目录被替换为联接或符号链接，拒绝写入新目标', async (t) => {
  const { root, folder, run } = setup(t);
  const other = join(root, '其他位置');
  fs.renameSync(folder, other);
  fs.symlinkSync(other, folder, 'junction');
  await assert.rejects(run(), { message: 'EXPORT_ACCESS' });
  assert.deepEqual(fs.readdirSync(other), []);
});

test('同步字幕不覆盖已有 LRC，关闭后只保存音频', async (t) => {
  const { run, folder, raw, target } = setup(t);
  const lyric = target.replace(/\.wav$/, '.lrc');
  fs.writeFileSync(lyric, 'existing');
  await assert.rejects(run(undefined, '新字幕'), /EXPORT_EXISTS/);
  assert.equal(fs.existsSync(target), false);
  await run();
  assert.deepEqual(fs.readFileSync(target), raw);
  assert.equal(fs.readFileSync(lyric, 'utf8'), 'existing');
  assert.equal(fs.readdirSync(folder).length, 2);
});

test('发布 WAV 失败时撤回本次字幕，保留外部已有文件', async (t) => {
  const { run, folder, target } = setup(t);
  await assert.rejects(
    run((p) => {
      if (p === 95) fs.writeFileSync(target, 'existing');
    }, '新字幕'),
    /EXPORT_EXISTS/
  );
  assert.equal(fs.readFileSync(target, 'utf8'), 'existing');
  assert.equal(fs.readdirSync(folder).length, 1);
});
