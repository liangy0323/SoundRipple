import { dialog, shell } from 'electron';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { IPC_CHANNELS } from '@soundripple/shared';
import type { RootChoice, StorageStatus } from '@soundripple/shared';
import { getSettings, SettingsError } from '@/modules/settings';
import type { WorkspaceManager } from '@/modules/workspace/manager';
import { getAppUserDataPath, isDev, isTrustedRendererUrl } from '@/utils';
import { handleRendererRequest } from './handle-renderer-request';

/**
 * 安装器只保存当前用户的建议值。已有库、开发版以及其他平台均不读取。
 */
const installerRoot = (): string => {
  if (isDev() || process.platform !== 'win32') return '';
  try {
    const path = readFileSync(getAppUserDataPath('installer-workspace.txt'), 'utf16le')
      .replace(/^\uFEFF/, '')
      .trim();
    return /^[a-z]:[\\/]/i.test(path) && isAbsolute(path) && !/[\r\n\0]/.test(path) ? path : '';
  } catch {
    return '';
  }
};

/**
 * 目录选择与回收都由主进程确认，渲染端只可传入意图。
 */
export const registerStorageHandlers = (workspace: WorkspaceManager): void => {
  handleRendererRequest(IPC_CHANNELS.SETTINGS_STORAGE_STATUS, (): StorageStatus => {
    try {
      const initialized = !!workspace.source();
      return {
        initialized,
        defaultRoot: getSettings().service.defaultRoot,
        installerRoot: initialized ? '' : installerRoot(),
      };
    } catch {
      throw new Error('无法读取工作目录记录，请检查应用数据目录。');
    }
  });

  handleRendererRequest(IPC_CHANNELS.SETTINGS_PICK_ROOT, async (win, choice: RootChoice) => {
    try {
      const { service } = getSettings();
      const suggested = choice === 'installer' && !workspace.source() ? installerRoot() : '';
      let path: string;
      if (choice === 'choose') {
        const result = await dialog.showOpenDialog(win, {
          title: '选择空文件夹作为 SoundRipple 工作目录',
          defaultPath: workspace.source() ? service.read().workRoot : undefined,
          properties: ['openDirectory', 'createDirectory'],
        });
        if (result.canceled || !result.filePaths[0]) return null;
        path = result.filePaths[0];
      } else if (choice === 'default') path = service.defaultRoot;
      else if (suggested) path = suggested;
      else throw new SettingsError('工作目录选项无效。');

      const moved = await workspace.move(
        path,
        choice === 'default',
        async (target, source) => {
          if (!source && target === path) return true;
          const result = await dialog.showMessageBox(win, {
            type: 'question',
            title: '本地工作目录',
            message: source ? '迁移作品库和媒体文件？' : '使用此工作目录？',
            detail: source
              ? [
                  '作品库　' + source.directory,
                  '媒体　' + source.root,
                  '迁移到　' + target,
                  '迁移期间暂停后台制作。将复制作品库和 projects、voices、imports、exports、cache 文件夹，校验通过后切换。原文件默认保留。',
                ].join('\n')
              : target,
            buttons: [source ? '开始迁移' : '使用此目录', '取消'],
            cancelId: 1,
            defaultId: 0,
          });
          return result.response === 0;
        },
        (progress) => {
          if (!win.isDestroyed() && !win.webContents.isDestroyed() && isTrustedRendererUrl(win.webContents.getURL()))
            win.webContents.send(IPC_CHANNELS.SETTINGS_STORAGE_PROGRESS, progress);
        }
      );
      if (!moved) return null;
      const { source, saved } = moved;
      if (source && !win.isDestroyed()) {
        try {
          const result = await dialog.showMessageBox(win, {
            type: 'info',
            title: '工作目录已切换',
            message: '校验通过，作品库已在新目录打开',
            detail: [
              '当前目录　' + saved.workRoot,
              '旧作品库　' + source.directory,
              source.ownedMedia
                ? '旧媒体　' + source.root + ' 下已复制的媒体子目录'
                : '自选旧媒体目录保留，请自行核对。',
              '建议先保留副本。清理只将上述旧数据移入系统回收站或废纸篓。',
            ].join('\n'),
            buttons: ['保留副本', process.platform === 'darwin' ? '将旧数据移到废纸篓' : '将旧数据移至回收站'],
            cancelId: 0,
            defaultId: 0,
          });
          if (result.response === 1) await moved.recycle((file) => shell.trashItem(file));
        } catch {
          if (!win.isDestroyed())
            await dialog
              .showMessageBox(win, {
                type: 'warning',
                message: '已启用新目录，旧数据未全部清理',
                detail: '请手动检查旧目录。不会执行永久删除。',
              })
              .catch(() => undefined);
        }
      }
      return saved;
    } catch (error) {
      if (error instanceof SettingsError) throw error;
      return Promise.reject(new Error('无法切换工作目录，请检查磁盘连接、可用空间、文件完整性和读写权限。'));
    }
  });
};
