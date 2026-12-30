import { registerPlayback } from '@/infrastructure/playback';
import { registerVoiceHandlers } from './modules/voices';
import { registerSettingsHandlers } from './modules/settings';
import { registerWorkspaceHandlers } from './modules/workspace';
import { registerAppHandlers } from './modules/app';
import { registerFileHandlers } from './modules/file';
import { registerThemeHandlers } from './modules/theme';
import { registerWindowHandlers } from './modules/window';

/**
 * 应用就绪后注册一次，重建主窗口时沿用现有处理器。
 */
export const registerIpcHandlers = (): void => {
  const workspace = registerWorkspaceHandlers();
  registerPlayback((id) => workspace.playback(id));
  registerSettingsHandlers(workspace);
  registerVoiceHandlers(workspace);
  registerAppHandlers();
  registerThemeHandlers();
  registerWindowHandlers();
  registerFileHandlers();
};
