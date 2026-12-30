import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import type { StorageSource } from '@/types';
import { SettingsError } from '../settings/validation';

const unsafe = /[<>:"/\\|?*\p{Cc}\p{Cf}]/gu;
const device = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/**
 * 提示文件名同时兼顾 Windows 设备名与 macOS 文件名字节上限，标题不能指定目录。
 */
export const waveName = (title: string): string => {
  const clean = title.replace(unsafe, ' ').replace(/\s+/g, ' ').trim();
  const name =
    Array.from(clean)
      .slice(0, 60)
      .join('')
      .replace(/^[. ]+|[. ]+$/g, '') || '有声剧';
  return (device.test(name) ? '_' : '') + name + '.wav';
};

/**
 * 保存对话框返回的位置只可用于外部 WAV。解析真实父目录，防止通过目录链接误写受管区域。
 */
export const waveTarget = async (selected: string, source: StorageSource): Promise<string> => {
  const name = basename(selected);
  const extension = extname(name);
  if (
    !isAbsolute(selected) ||
    !name ||
    name !== name.replace(unsafe, '') ||
    device.test(name) ||
    /[. ]$/.test(name) ||
    (extension && extension.toLowerCase() !== '.wav') ||
    name.toLowerCase() === '.wav'
  )
    throw new SettingsError('请使用有效的文件名并保存为 .wav 文件。');
  const parent = await realpath(dirname(selected));
  for (const root of new Set([source.directory, source.root])) {
    const path = relative((await realpath(root)).normalize('NFC').toLowerCase(), parent.normalize('NFC').toLowerCase());
    if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep)) continue;
    // 旧媒体根可能是整块磁盘，只有约定子目录归工作区管理。
    if (
      root === source.root &&
      root !== source.directory &&
      !source.ownedMedia &&
      !['projects', 'voices', 'imports', 'exports', 'cache'].includes(path.split(sep)[0])
    )
      continue;
    throw new SettingsError('请选择 SoundRipple 工作目录以外的位置，避免文件随作品库迁移。');
  }
  return join(parent, extension ? name : name + '.wav');
};

/**
 * 只定位成功记录中的普通文件，不跟随已经被替换为链接的位置。
 */
export const checkDelivery = async (target: string): Promise<void> => {
  const folder = dirname(target);
  if (
    !isAbsolute(target) ||
    extname(target).toLowerCase() !== '.wav' ||
    relative(folder, await realpath(folder)) ||
    !(await lstat(target)).isFile()
  )
    throw new Error('EXPORT_MISSING');
};
