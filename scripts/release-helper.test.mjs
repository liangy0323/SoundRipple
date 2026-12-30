import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { metadata, packagesFor, stage, prepareNotes } from './release-helper.mjs';

async function fixture(t, version = '0.1.0') {
  const root = await mkdtemp(join(tmpdir(), 'soundripple-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['.', 'apps/main', 'apps/renderer', 'packages/preload', 'packages/shared']) {
    await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, dir, 'package.json'), JSON.stringify({ version }));
  }
  return root;
}

test('发布标签须与五个包相符，预发布与正式版分开', async (t) => {
  const root = await fixture(t);
  assert.deepEqual(await metadata(root, { EVENT_NAME: 'push', REF_NAME: 'v0.1.0' }), {
    tag: 'v0.1.0',
    version: '0.1.0',
    prerelease: false,
  });
  await assert.rejects(metadata(root, { EVENT_NAME: 'push', REF_NAME: 'v0.1.1' }), /标签/);
  await assert.rejects(metadata(root, { INPUT_TAG: 'v0.1.0\nx=true' }), /标签/);
  await writeFile(join(root, 'packages/shared/package.json'), '{"version":"0.0.1"}');
  await assert.rejects(metadata(root, {}), /版本与根清单不一致/);
  const beta = await fixture(t, '1.0.0-beta.2');
  assert.equal((await metadata(beta, { INPUT_TAG: 'v1.0.0-beta.2' })).prerelease, true);
  await assert.rejects(metadata(await fixture(t, '0.1.0-01'), {}), /无效/);
});

test('只汇集指定版本的六个包，生成可复算的摘要和下载清单', async (t) => {
  const root = await fixture(t);
  const meta = await metadata(root, {});
  const repo = 'owner/SoundRipple';
  const src = join(root, 'release');
  const dest = join(root, 'release-assets');
  await mkdir(src);
  const assets = packagesFor(meta.version);
  await writeFile(join(src, 'SoundRipple-0.0.1-win-x64.zip'), 'outdated');
  for (const [i, asset] of assets.entries()) {
    const data = Buffer.alloc(1024 * 1024, i);
    if (asset.fileName.endsWith('.dmg')) data.write('koly', data.length - 512);
    else data.write(asset.fileName.endsWith('.exe') ? 'MZ' : 'PK\x03\x04');
    await writeFile(join(src, asset.fileName), data);
  }
  await assert.rejects(stage(root, meta.version, 'darwin', 'x64', 'macos-arm64'), /不匹配/);
  await stage(root, meta.version, 'win32', 'x64', 'windows-x64');
  assert.equal((await readdir(dest)).length, 2);
  await assert.rejects(prepareNotes(root, meta, repo), { code: 'ENOENT' });
  for (const arch of ['arm64', 'x64']) await stage(root, meta.version, 'darwin', arch, 'macos-' + arch);
  await prepareNotes(root, meta, repo);
  const manifest = JSON.parse(await readFile(join(dest, 'latest.json'), 'utf8'));
  assert.equal(manifest.releaseUrl, 'https://github.com/owner/SoundRipple/releases/tag/v0.1.0');
  assert.equal(manifest.assets.length, 6);
  const sums = await readFile(join(dest, 'SHA256SUMS.txt'), 'utf8');
  const body = await readFile(join(root, 'release-body.md'), 'utf8');
  for (const asset of manifest.assets) {
    const data = await readFile(join(src, asset.fileName));
    const sha = createHash('sha256').update(data).digest('hex');
    assert.equal(asset.sha256, sha);
    assert.equal(asset.size, data.length);
    assert.ok(sums.includes(sha + '  ' + asset.fileName + '\n'));
    assert.ok(body.includes('/download/v0.1.0/' + asset.fileName));
  }
  const file = join(dest, assets[1].fileName);
  await writeFile(file, Buffer.alloc(1024 * 1024));
  await assert.rejects(prepareNotes(root, meta, repo), /格式不匹配/);
  await writeFile(file, '');
  await assert.rejects(prepareNotes(root, meta, repo), /大小异常/);
  await writeFile(join(dest, 'unrelated.zip'), '');
  await assert.rejects(prepareNotes(root, meta, repo), /非本次发行文件/);
});
