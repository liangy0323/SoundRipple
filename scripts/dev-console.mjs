import { performance } from 'node:perf_hooks';
import { stripVTControlCharacters } from 'node:util';

const STAGES = {
  shared: ['正在编译共享模块', '共享模块编译'],
  preload: ['正在构建预加载脚本', '预加载脚本构建'],
  main: ['正在编译主进程', '主进程编译'],
  renderer: ['等待渲染服务', '渲染服务就绪'],
  electron: ['等待主窗口显示', '主窗口已显示'],
};
const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;

/**
 * 开发控制台只管理展示。非交互终端逐行输出，不写入颜色和光标控制符。
 * 只有收到调用方的完成通知才会标记成功，所有时间均来自当前会话的单调时钟。
 *
 * @param {object} options 终端输出流、版本号和详细日志开关。
 * @returns 提供阶段进度、热更新和退出摘要的会话对象。
 */
export const createDevConsole = ({ version, electronVersion, isVerbose, output = process.stdout }) => {
  const startedAt = performance.now();
  const isInteractive = output.isTTY && process.env.TERM !== 'dumb' && !process.env.CI;
  const canAnimate = isInteractive && !isVerbose;
  const hasColor = isInteractive && !('NO_COLOR' in process.env) && process.env.FORCE_COLOR !== '0';
  const color = (code, text) => (hasColor ? `\x1b[${code}m${text}\x1b[0m` : text);
  const accent = (text) => color('38;2;45;212;191', text);
  const muted = (text) => color('90', text);
  const width = () => Math.min(output.columns || 80, 92);
  // 中文按双列计算，窄终端允许右侧信息换行。
  const columns = (text) => stripVTControlCharacters(text).replace(/\p{Script=Han}/gu, '  ').length;
  const row = (left, right) => {
    const gap = width() - 4 - columns(left) - columns(right);
    return `  ${left}${gap < 3 ? '\n  ' : ' '.repeat(gap)}${right}`;
  };
  const write = (text = '') => output.write(`${text}\n`);
  let stage = 'preflight';
  let stageStart;
  let timer;
  let frame = 0;

  const clearProgress = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = undefined;
    output.write('\r\x1b[2K');
  };

  const header = () => {
    const brand = accent('▃▇▃ ') + color('1;38;2;45;212;191', 'SoundRipple');
    const title = `${brand}  ${muted('v' + version)}  ${color('1;30;48;2;45;212;191', ' DEV ')}`;
    const runtime = `Electron ${electronVersion} · Node ${process.versions.node}`;
    write();
    write(row(title, muted(runtime)) + '\n');
  };

  const stageRow = (symbol, label) => {
    const time = seconds(performance.now() - stageStart);
    const detail = width() >= 48 ? muted(label + ' '.repeat(20 - columns(label))) : '';
    return `  ${accent(symbol)}  ${stage.padEnd(13)}${detail}${muted(time.padStart(8))}`;
  };

  const begin = (name) => {
    stage = name;
    stageStart = performance.now();
    if (!canAnimate) {
      write(`  ·  ${stage.padEnd(13)}${muted(STAGES[stage][0])}`);
      return;
    }
    const render = () => {
      const symbol = FRAMES[frame++ % FRAMES.length];
      output.write(`\r\x1b[2K${stageRow(symbol, STAGES[stage][0])}`);
    };
    render();
    timer = setInterval(render, 90);
  };

  const complete = () => {
    clearProgress();
    write(stageRow('✓', STAGES[stage][1]));
  };

  const ready = (url) => {
    stage = 'runtime';
    const time = seconds(performance.now() - startedAt);
    const status = `${accent('●  Ready')} in ${time}${width() < 54 ? '\n  ' : '     '}${color('94', url)}`;
    write('\n' + row(status, `Ctrl+C ${muted('结束会话')}`));
    write(muted('  ' + '─'.repeat(Math.max(0, width() - 4))) + '\n');
  };

  // 仅过滤已知的启动回显。诊断、堆栈和未知格式的输出一律保留。
  const log = (line, stream = output) => {
    const plain = stripVTControlCharacters(line);
    if (!isVerbose && (!plain.trim() || /^\$ (?:tsc\b|rsbuild dev\b)|^Rsbuild v\d/.test(plain))) return;
    const update = plain.match(/^\[soundripple:hmr\] (\d+) (.+)$/);
    if (timer) output.write('\r\x1b[2K');
    if (update) {
      const [, duration, file] = update;
      const clock = new Date().toTimeString().slice(0, 8);
      write(row(`${muted(clock)}   ${accent('hmr')}   ${file}`, muted(duration + ' ms')));
    } else {
      stream.write((hasColor ? line : plain) + '\n');
    }
  };

  const fail = (message, hint, command) => {
    clearProgress();
    process.stderr.write(`  ${color('91', '×  ' + stage.padEnd(13))}${message}\n\n`);
    if (hint) process.stderr.write(`     ${muted(hint)}\n\n`);
    if (command) process.stderr.write(`     ${accent(command.replaceAll('\n', '\n     '))}\n\n`);
  };

  const end = () => {
    clearProgress();
    write(muted(`\n  已结束开发会话  ·  ${seconds(performance.now() - startedAt)}\n`));
  };

  return { header, begin, complete, ready, log, fail, end, clearProgress };
};
