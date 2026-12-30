import { existsSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

import { isDev } from './env';

/**
 * 编译后的主进程根目录，由 utils/modules 返回 dist。打包后此目录位于 app.asar 内。
 */
const mainDistDirectory = path.resolve(__dirname, '../..');

/**
 * 编导入口随主进程一起编译，开发目录和安装包内使用同一个相对位置。
 */
export const getAgentWorkerPath = (): string => path.join(mainDistDirectory, 'agent', 'worker.js');

/** 原生输入探针从解包目录执行，不经过命令行解析器。 */
export const getInputProbePath = (): string =>
  path.join(
    mainDistDirectory.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'),
    'native',
    process.platform === 'win32' ? 'input-state.exe' : 'input-state'
  );

/**
 * 开发时读取仓库品牌目录，打包后读取随包分发的 brand 目录。
 * Windows 优先使用多尺寸 ICO，缺失时回退到 PNG。无可用资源时保留系统图标。
 */
export const getAppIconPath = (): string | undefined => {
  const brandDirectory = isDev()
    ? path.resolve(mainDistDirectory, '../../../resources/brand')
    : path.join(process.resourcesPath, 'brand');
  const iconFiles = process.platform === 'win32' ? ['soundripple.ico', 'soundripple.png'] : ['soundripple.png'];
  return iconFiles.map((file) => path.join(brandDirectory, file)).find((filePath) => existsSync(filePath));
};

/**
 * 返回 Preload 桥接入口的绝对路径。开发时使用工作区产物，打包后使用 extraResources 中的副本。
 */
export const getPreloadPath = (): string => {
  if (isDev()) {
    return path.resolve(mainDistDirectory, '../../../packages/preload/dist/index.js');
  }
  return path.join(process.resourcesPath, 'preload/index.js');
};

/**
 * 返回打包版渲染页面的绝对路径，供 BrowserWindow 通过 file 协议加载。
 */
export const getProdRendererIndexPath = (): string => {
  return path.join(process.resourcesPath, 'renderer/index.html');
};

/**
 * 拼接当前应用的用户数据路径，供主进程定位本地文件。
 *
 * @param segments 追加到 userData 目录下的相对路径片段。
 * @returns 归一化后的绝对路径。
 */
export const getAppUserDataPath = (...segments: string[]): string => {
  return path.join(app.getPath('userData'), ...segments);
};
