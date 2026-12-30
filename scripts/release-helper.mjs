import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, copyFile, lstat, mkdir, open, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packages = ['.', 'apps/main', 'apps/renderer', 'packages/preload', 'packages/shared'];
const semver =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[\da-z-]*[a-z-][\da-z-]*)(?:\.(?:0|[1-9]\d*|[\da-z-]*[a-z-][\da-z-]*))*)?$/i;

/** 统一校验本地、标签推送和手动发版的版本。 */
export async function metadata(root, env) {
  const versions = await Promise.all(
    packages.map(async (dir) => {
      const file = join(dir, 'package.json');
      return { file, version: JSON.parse(await readFile(join(root, file), 'utf8')).version };
    })
  );
  const version = versions[0].version;
  if (typeof version !== 'string' || !semver.test(version)) throw new Error('无效的发行版本号');
  for (const item of versions) {
    if (item.version !== version) throw new Error(item.file + ' 版本与根清单不一致，应为 ' + version);
  }
  const tag = 'v' + version;
  if ((env.EVENT_NAME === 'push' && env.REF_NAME !== tag) || (env.INPUT_TAG?.trim() && env.INPUT_TAG.trim() !== tag))
    throw new Error('发布标签与版本不一致，应为 ' + tag);
  return { version, tag, prerelease: version.includes('-') };
}

/** 文件名只来自受控的平台列表，避免发布旧包、调试文件或错误架构。 */
export function packagesFor(version) {
  const prefix = 'SoundRipple-' + version;
  return [
    {
      target: 'windows-x64',
      platform: 'win32',
      arch: 'x64',
      packageKind: 'nsis',
      fileName: prefix + '-win-x64-setup.exe',
    },
    {
      target: 'windows-x64',
      platform: 'win32',
      arch: 'x64',
      packageKind: 'portable-zip',
      fileName: prefix + '-win-x64.zip',
    },
    ...['arm64', 'x64'].flatMap((arch) =>
      ['dmg', 'zip'].map((ext) => ({
        target: 'macos-' + arch,
        platform: 'darwin',
        arch,
        packageKind: ext === 'zip' ? 'mac-zip' : 'dmg',
        fileName: prefix + '-mac-' + arch + '.' + ext,
      }))
    ),
  ];
}

async function checkPackage(file) {
  const info = await lstat(file);
  if (!info.isFile() || info.size < 1024 * 1024) throw new Error('发行文件缺失或大小异常 ' + file);
  const handle = await open(file, 'r');
  try {
    const dmg = file.endsWith('.dmg');
    const signature = dmg ? 'koly' : file.endsWith('.exe') ? 'MZ' : 'PK\x03\x04';
    const bytes = Buffer.alloc(signature.length);
    await handle.read(bytes, 0, bytes.length, dmg ? info.size - 512 : 0);
    if (bytes.toString('latin1') !== signature) throw new Error('发行文件格式不匹配 ' + file);
  } finally {
    await handle.close();
  }
  return info.size;
}

/** 每台原生构建机只汇集当前平台的两个指定文件。 */
export async function stage(root, version, platform, arch, target) {
  const files = packagesFor(version).filter((item) => item.platform === platform && item.arch === arch);
  if (!files.length || (target && files[0].target !== target))
    throw new Error('构建机与发布目标不匹配 ' + platform + ' ' + arch);
  const dest = join(root, 'release-assets');
  await mkdir(dest, { recursive: true });
  for (const { fileName } of files) {
    const src = join(root, 'release', fileName);
    await checkPackage(src);
    await copyFile(src, join(dest, fileName));
    console.log('已核验发行包', fileName);
  }
}

export async function checksum(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** 校验三平台交付物并以同一份摘要生成下载清单和校验文件。 */
export async function prepareNotes(root, meta, repo) {
  const { version, tag } = meta;
  const folder = join(root, 'release-assets');
  const expected = packagesFor(version);
  const files = await readdir(folder);
  const allowed = new Set([...expected.map((item) => item.fileName), 'SHA256SUMS.txt', 'latest.json']);
  for (const file of files) if (!allowed.has(file)) throw new Error('发现非本次发行文件 ' + file);
  const assets = [];
  for (const { fileName, platform, arch, packageKind } of expected) {
    const path = join(folder, fileName);
    const size = await checkPackage(path);
    assets.push({ platform, arch, packageKind, fileName, size, sha256: await checksum(path) });
  }
  const releaseUrl = 'https://github.com/' + repo + '/releases/tag/' + tag;
  const note = join(root, 'docs', 'releases', tag + '.md');
  let highlights = [];
  try {
    highlights = (await readFile(note, 'utf8'))
      .split(/\r?\n/)
      .filter((line) => line.startsWith('- '))
      .map((line) => line.slice(2));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const manifest = { schemaVersion: 1, ...meta, publishedAt: new Date().toISOString(), releaseUrl, highlights, assets };
  await writeFile(join(folder, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const sums = assets.map((asset) => asset.sha256 + '  ' + asset.fileName).join('\n') + '\n';
  await writeFile(join(folder, 'SHA256SUMS.txt'), sums);
  const base = 'https://github.com/' + repo + '/releases/download/' + tag + '/';
  const link = (asset) => '[' + asset.fileName + '](' + base + asset.fileName + ')';
  const body = [
    '## SoundRipple（声漾） ' + tag,
    '',
    ...highlights.map((line) => '- ' + line),
    '',
    '### 选择下载包',
    '',
    '| 系统 | 安装包 | ZIP 压缩包 |',
    '| --- | --- | --- |',
    ...['Windows x64', 'macOS Apple Silicon', 'macOS Intel'].map(
      (platform, i) => '| ' + platform + ' | ' + link(assets[i * 2]) + ' | ' + link(assets[i * 2 + 1]) + ' |'
    ),
    '',
    '安装前可用 [SHA256SUMS.txt](' +
      base +
      'SHA256SUMS.txt) 核对下载文件。Windows 安装包未使用发布证书签名，macOS 应用使用本地签名，未公证。系统可能提示未知发布者或阻止打开。',
    '',
    '首次启动请选择本地创作目录。文本模型和语音服务需要自行配置。启用文本模型后，首次打开待制作单集会自动提取正文，可能产生文本费用。录制前请核对分段和费用。',
    '',
    '[使用说明](https://github.com/' +
      repo +
      '/blob/' +
      tag +
      '/README.md) · [模型与语音配置](https://github.com/' +
      repo +
      '/blob/' +
      tag +
      '/docs/design/settings.md)',
    '',
  ];
  await writeFile(join(root, 'release-body.md'), body.join('\n'));
  console.log('已核验六个发行文件\n' + sums);
  return manifest;
}

async function main(command) {
  const root = process.cwd();
  const env = process.env;
  const meta = await metadata(root, env);
  switch (command) {
    case 'verify':
      if (env.GITHUB_OUTPUT)
        await appendFile(
          env.GITHUB_OUTPUT,
          Object.entries(meta)
            .map(([k, v]) => k + '=' + v + '\n')
            .join('')
        );
      console.log('Release metadata verified', meta);
      break;
    case 'stage':
      await stage(root, meta.version, process.platform, process.arch, env.BUILD_TARGET);
      break;
    case 'prepare-notes':
      await prepareNotes(root, meta, env.GITHUB_REPOSITORY || 'liangy0323/SoundRipple');
      break;
    default:
      throw new Error('用法 node scripts/release-helper.mjs verify|stage|prepare-notes');
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2]);
