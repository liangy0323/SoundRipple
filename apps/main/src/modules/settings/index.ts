import { DatabaseSync } from 'node:sqlite';
import { app } from 'electron';
import { getAppUserDataPath, isDev } from '@/utils';
import { SettingsService } from './service';
import { systemSecretCodec } from './secrets';
import { createConnectionCheck } from './probe';

export { checkUpdates, clearCache, inspectLocal } from './maintenance';
export { SettingsError } from './validation';

/**
 * 首次访问才打开配置库，设置故障不阻断已有作品的读取。
 */
const openSettings = () => {
  const dev = isDev();
  const db = new DatabaseSync(getAppUserDataPath(dev ? 'settings-dev.sqlite' : 'settings.sqlite'));
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=1000');
    const service = new SettingsService(db, systemSecretCodec, getAppUserDataPath(dev ? 'media-dev' : 'media'));
    app.once('quit', () => db.close());
    return { db, service, test: createConnectionCheck(service) };
  } catch (error) {
    db.close();
    throw error;
  }
};

let settings: ReturnType<typeof openSettings> | undefined;

/**
 * 同一次运行共用写入队列。
 */
export const getSettings = (): ReturnType<typeof openSettings> => (settings ??= openSettings());
