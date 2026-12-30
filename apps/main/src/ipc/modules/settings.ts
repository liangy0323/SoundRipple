import { app } from 'electron';
import type { WorkspaceManager } from '@/modules/workspace/manager';
import { registerStorageHandlers } from './storage';
import { IPC_CHANNELS } from '@soundripple/shared';
import type { ConnectionCheck } from '@soundripple/shared';
import { checkUpdates, clearCache, getSettings, inspectLocal, SettingsError } from '@/modules/settings';
import { handleRendererRequest } from './handle-renderer-request';

/**
 * 除受控校验文案外，不向页面传播 SQL、路径或系统密钥库的内部错误。
 */
const publicResult = async <T>(run: () => T | Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (error instanceof SettingsError) throw error;
    return Promise.reject(new Error('本地设置读写失败，请检查存储权限后重试。'));
  }
};

/**
 * 复用工作台顶层页面身份校验，禁止页面直接持有凭据读取能力。
 */
export const registerSettingsHandlers = (workspace: WorkspaceManager): void => {
  registerStorageHandlers(workspace);
  handleRendererRequest(IPC_CHANNELS.SETTINGS_PREFLIGHT, () =>
    publicResult(() => getSettings().service.preflightSpeech())
  );
  handleRendererRequest(IPC_CHANNELS.SETTINGS_READ, () => publicResult(() => getSettings().service.read()));
  handleRendererRequest(IPC_CHANNELS.SETTINGS_APPLY, (_win, input: unknown) =>
    publicResult(() => getSettings().service.apply(input))
  );
  handleRendererRequest(IPC_CHANNELS.SETTINGS_TEST, (_win, input: ConnectionCheck) =>
    publicResult(() => getSettings().test(input))
  );
  handleRendererRequest(IPC_CHANNELS.SETTINGS_INSPECT, () => publicResult(() => inspectLocal(getSettings().db)));
  handleRendererRequest(IPC_CHANNELS.SETTINGS_CLEAR_CACHE, (_win, revision: string) =>
    publicResult(() => workspace.exclusive(() => clearCache(getSettings().db, revision)))
  );
  handleRendererRequest(IPC_CHANNELS.SETTINGS_CHECK_UPDATES, () => checkUpdates(app.getVersion()));
};
