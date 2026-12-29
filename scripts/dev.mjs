import { spawn, spawnSync } from 'node:child_process';
import { get } from 'node:http';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createDevConsole } from './dev-console.mjs';

const root = new URL('../', import.meta.url);
const pnpm = process.env.npm_execpath;
const children = new Set();
const shutdown = new AbortController();
const isWindows = process.platform === 'win32';
const isVerbose = process.argv[2] === '--verbose';
const require = createRequire(new URL('apps/main/package.json', root));
const terminal = createDevConsole({
  version: require('../../package.json').version,
  electronVersion: require('electron/package.json').version,
  isVerbose,
});

/**
 * 两个进程共用同一个端口，默认使用 3188，可通过当前会话的环境变量临时覆盖。
 *
 * @returns {number} Renderer 监听的端口，配置非法时抛出错误。
 */
function getRendererPort() {
  const port = Number(process.env.RENDERER_DEV_PORT ?? 3188);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('RENDERER_DEV_PORT 必须是 1 至 65535 的整数。');
  }
  return port;
}

/**
 * 预检端口，避免把已存在的 HTTP 服务识别成当前会话的 Rsbuild。
 *
 * @param {number} port 要检查的端口。无法绑定时拒绝，调用方应停止启动流程。
 */
function assertPortAvailable(port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, () => server.close(resolve));
  });
}

/**
 * 复用当前 pnpm 入口，按行转发两条输出流，避免子进程日志与进度行交错。
 *
 * @param {string[]} args 传给 pnpm 的工作区命令和参数。
 * @param {NodeJS.ProcessEnv} env 开发会话的环境变量，包含两个进程共用的端口。
 * @param {() => void} [onWindowShown] 仅桌面进程可发送的窗口显示通知。
 * @returns {Promise<void>} 子进程正常退出时完成，启动失败或异常退出时拒绝。
 */
function runPnpm(args, env, onWindowShown) {
  const command = /\.[cm]?js$/i.test(pnpm) ? [process.execPath, pnpm] : [pnpm];
  const [bin, ...prefix] = command;
  const child = spawn(bin, [...prefix, ...args], {
    cwd: root,
    env,
    stdio: ['inherit', 'pipe', 'pipe'],
    detached: !isWindows,
    windowsHide: true,
  });
  children.add(child);

  for (const [input, output] of [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ]) {
    const lines = createInterface({ input, crlfDelay: Infinity });
    lines.on('line', (line) => {
      if (onWindowShown && line === '[soundripple:window-shown]') onWindowShown();
      else terminal.log(line, output);
    });
  }

  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`pnpm ${args.join(' ')} 退出（${signal ?? code}）。`));
    });
  }).finally(() => children.delete(child));
}

/**
 * 首次编译成功后才启动 Electron。探测直连本机，并在会话结束时取消。
 *
 * @param {string} url 开发窗口将要加载的本地地址。启动超时时拒绝。
 */
async function waitForRenderer(url) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const ready = await new Promise((resolve) => {
      const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(1_000)]);
      const request = get(new URL('/_soundripple/ready', url), { agent: false, signal }, (response) => {
        response.resume();
        resolve(response.statusCode === 204 && response.headers['x-soundripple-renderer'] === 'ready');
      });
      request.once('error', () => resolve(false));
    });
    if (ready) return;
    await delay(250, undefined, { signal: shutdown.signal });
  }
  throw new Error(`等待 Renderer 编译成功超时（${url}），请检查上方的 Rsbuild 日志。`);
}

/**
 * 回收本次会话的子进程树。Windows 用 taskkill，其他平台按进程组发送退出信号。
 */
function stop() {
  if (shutdown.signal.aborted) return;
  terminal.clearProgress();
  shutdown.abort();

  for (const child of children) {
    if (!child.pid) continue;
    if (isWindows) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  }
}

try {
  if (!pnpm || process.argv.length !== (isVerbose ? 3 : 2)) throw new Error('请运行 pnpm dev 或 pnpm dev:verbose。');

  for (const signal of isWindows ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : ['SIGINT', 'SIGTERM']) {
    process.once(signal, stop);
  }

  terminal.header();
  const port = getRendererPort();
  const url = `http://localhost:${port}`;
  const noProxy = [process.env.NO_PROXY, process.env.no_proxy, 'localhost,127.0.0.1,::1'].filter(Boolean).join(',');
  const env = {
    ...process.env,
    RENDERER_DEV_PORT: String(port),
    SOUNDRIPPLE_DEV_CONSOLE: isVerbose ? 'verbose' : 'compact',
    NO_PROXY: noProxy,
    no_proxy: noProxy,
  };
  await assertPortAvailable(port);

  // shared 的产物同时供 Preload、Electron 主进程和 Rsbuild 使用，必须先编译。
  for (const name of ['shared', 'preload', 'main']) {
    shutdown.signal.throwIfAborted();
    terminal.begin(name);
    const args = ['--filter', `@soundripple/${name}`, 'run', 'build'];
    if (!isVerbose && name === 'preload') args.push('--log-level=warning');
    await runPnpm(args, env);
    shutdown.signal.throwIfAborted();
    terminal.complete();
  }

  shutdown.signal.throwIfAborted();
  terminal.begin('renderer');
  const renderer = runPnpm(['--filter', '@soundripple/renderer', 'run', 'dev'], env).then(() => {
    throw new Error('Rsbuild 已退出。');
  });
  await Promise.race([renderer, waitForRenderer(url)]);
  terminal.complete();

  shutdown.signal.throwIfAborted();
  terminal.begin('electron');
  const shown = Promise.withResolvers();
  // 仅根项目 pnpm dev 启动的桌面进程允许写盘，忽略终端中残留的日志目录。
  const desktopEnv = { ...env };
  delete desktopEnv.SOUNDRIPPLE_DEV_ROOT;
  if (
    !isVerbose &&
    process.env.npm_lifecycle_event === 'dev' &&
    process.env.npm_config_user_agent?.startsWith('pnpm/')
  ) {
    desktopEnv.SOUNDRIPPLE_DEV_ROOT = fileURLToPath(root);
  }
  const electron = runPnpm(['--filter', '@soundripple/main', 'exec', 'electron', '.'], desktopEnv, shown.resolve);
  const timeout = setTimeout(() => shown.reject(new Error('等待主窗口显示超时，请检查 Electron 日志。')), 60_000);
  try {
    await Promise.race([
      renderer,
      electron.then(() => {
        throw new Error('主窗口显示前进程已退出，请检查是否已有 SoundRipple 实例。');
      }),
      shown.promise,
    ]);
  } finally {
    clearTimeout(timeout);
  }
  terminal.complete();
  terminal.ready(url);
  await Promise.race([renderer, electron]);
} catch (error) {
  if (!shutdown.signal.aborted) {
    if (error.code === 'EADDRINUSE') {
      const alternative = error.port === 65535 ? error.port - 1 : error.port + 1;
      terminal.fail(
        `端口 ${error.port} 已被占用`,
        '桌面端尚未启动。可关闭占用进程，或在当前终端换端口',
        isWindows ? `$env:RENDERER_DEV_PORT = '${alternative}'\npnpm dev` : `RENDERER_DEV_PORT=${alternative} pnpm dev`
      );
    } else {
      terminal.fail(error.message);
    }
    process.exitCode = 1;
  }
} finally {
  stop();
  if (!process.exitCode) terminal.end();
}
