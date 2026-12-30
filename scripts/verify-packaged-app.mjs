import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, constants, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
assert.ok(windows || process.platform === 'darwin', '请在 Windows 或 macOS 构建机上验收桌面应用。');
const mac = join(root, 'release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'SoundRipple.app', 'Contents');
const unpacked = join(root, 'release', 'win-unpacked');
const executable = windows ? join(unpacked, 'SoundRipple.exe') : join(mac, 'MacOS', 'SoundRipple');
const resources = windows ? join(unpacked, 'resources') : join(mac, 'Resources');
const renderer = join(resources, 'renderer', 'index.html');
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;

await access(executable, constants.X_OK);
await access(join(resources, 'app.asar'));
await access(join(resources, 'preload', 'index.js'));
await access(renderer);
await access(join(resources, 'brand', 'soundripple.png'));
await access(
  join(resources, 'app.asar.unpacked', 'dist', 'native', windows ? 'input-state.exe' : 'input-state'),
  constants.X_OK
);

/** 仅连接本次子进程的回环端口，按打包后页面的文件路径识别主窗口。 */
async function findPage(child, profile, signal) {
  let port;
  let startupError;
  child.on('error', (error) => (startupError = error));
  child.stderr.setEncoding('utf8');
  let buffer = '';
  child.stderr.on('data', (chunk) => {
    buffer = (buffer + chunk).slice(-8192);
    port ??= /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(buffer)?.[1];
  });
  while (!signal.aborted) {
    if (startupError) throw startupError;
    assert.equal(child.exitCode, null, '主进程在首屏加载前退出。');
    if (!port) {
      const data = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
      port = /^(\d+)\r?\n/.exec(data)?.[1];
    }
    if (port) {
      const response = await fetch('http://127.0.0.1:' + port + '/json/list', { signal });
      assert.ok(response.ok, '无法获取主窗口。');
      const pages = await response.json();
      for (const page of pages) {
        if (page.type !== 'page' || !page.url.startsWith('file:') || fileURLToPath(page.url) !== renderer) continue;
        const url = new URL(page.webSocketDebuggerUrl);
        assert.equal(url.origin, 'ws://127.0.0.1:' + port);
        return url;
      }
    }
    await delay(100);
  }
  throw new Error('等待打包后的工作台页面超时。');
}

/** 在实际渲染页中执行。先核对新用户目录，再通过首次启动界面创建临时作品库。 */
async function checkStartup(expected) {
  const waitFor = async (probe, label) => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (probe()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(label);
  };
  await waitFor(() => document.readyState === 'complete', '渲染资源未加载');
  const api = window.electronAPI;
  if (!api?.settings || !api.app || !api.workspace || !api.tasks) throw new Error('预加载桥未就绪');
  if (typeof window.require === 'function' || window.process?.versions?.node)
    throw new Error('渲染页意外获得 Node 能力');
  const info = await api.app.getInfo();
  if (info.platform !== expected.platform || info.arch !== expected.arch || info.version !== expected.version)
    throw new Error('应用平台、架构或版本不符');
  const initial = await api.settings.storageStatus();
  if (initial.initialized || initial.installerRoot || initial.defaultRoot !== expected.directory)
    throw new Error('创作空间未隔离，已中止');
  const visible = (selector) => document.querySelector(selector)?.getClientRects().length;
  const setup = '.workspace-setup__actions button:last-child';
  await waitFor(() => visible(setup), '首启界面不可见');
  document.querySelector(setup).click();
  await waitFor(
    () =>
      visible('.page-workspace') && document.querySelectorAll('.page-workspace .creation-entries__item').length === 3,
    '创建临时工作区后未进入工作台'
  );
  const [status, snapshot, tasks] = await Promise.all([
    api.settings.storageStatus(),
    api.workspace.load(),
    api.tasks.list(),
  ]);
  if (!status.initialized || snapshot.dramas.length !== 0 || tasks.tasks.length !== 0)
    throw new Error('临时作品库或任务队列状态异常');
  return 'ready';
}

/** 通过 Electron 本机调试通道验证正式产物，测试结束后关闭连接。 */
async function inspect(url, directory, signal) {
  const socket = new WebSocket(url);
  let sequence = 0;
  const evaluate = async (expression) => {
    const id = ++sequence;
    socket.send(
      JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true },
      })
    );
    while (!signal.aborted) {
      const [message] = await once(socket, 'message', { signal });
      const reply = JSON.parse(message.data);
      if (reply.id === id) return reply;
    }
    throw new Error('等待渲染页响应超时。');
  };
  try {
    await once(socket, 'open', { signal });
    // 目标列表先更新为正式 URL，执行上下文可能还在空白页。只对无副作用的就绪查询轮询。
    for (;;) {
      const ready = await evaluate(
        "location.protocol === 'file:' && document.readyState === 'complete' && !!document.getElementById('root')"
      );
      if (ready.result?.result?.value) break;
      if (signal.aborted) throw new Error('渲染资源未加载。');
      await delay(100);
    }
    const expected = { platform: process.platform, arch: process.arch, version, directory };
    const expression = '(' + checkStartup.toString() + ')(' + JSON.stringify(expected) + ')';
    const reply = await evaluate(expression);
    assert.ok(!reply.error, '执行渲染页验收失败。');
    const failure = reply.result.exceptionDetails;
    if (failure) throw new Error(failure.exception?.description?.split('\n')[0] || '渲染页检查失败。');
    assert.equal(reply.result.result.value, 'ready');
  } finally {
    socket.close();
  }
}

const profile = await mkdtemp(join(await realpath(tmpdir()), 'soundripple-smoke-'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(
  executable,
  [
    '--user-data-dir=' + profile,
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    '--disable-background-networking',
    '--disable-backgrounding-occluded-windows',
    '--disable-gpu',
  ],
  { env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
);
const closed = new Promise((done) => child.once('close', done));
try {
  const signal = AbortSignal.timeout(60_000);
  const url = await findPage(child, profile, signal);
  await inspect(url, resolve(profile, 'media'), signal);
  console.log('SoundRipple', version, process.platform, process.arch, '首启、工作台、预加载桥和本地作品库验收通过。');
} finally {
  if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
  await Promise.race([closed, delay(5000, undefined, { ref: false })]);
  if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await closed;
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
}
