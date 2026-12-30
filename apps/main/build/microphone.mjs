import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// 构建时编译只读探针。运行时无需安装 SDK、脚本解释器或 Node 原生扩展。
mkdirSync('dist/native', { recursive: true });
const options = { stdio: 'inherit', windowsHide: true };
if (process.platform === 'win32') {
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const output = join('dist', 'native', 'input-state.exe');
  execFileSync(compiler, ['/nologo', '/optimize+', '/out:' + output, join('build', 'InputState.cs')], options);
}
if (process.platform === 'darwin') {
  execFileSync('/usr/bin/xcrun', ['swiftc', '-O', 'build/InputState.swift', '-o', 'dist/native/input-state'], options);
}
