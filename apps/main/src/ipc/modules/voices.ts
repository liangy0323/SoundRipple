import { systemPreferences } from 'electron';
import { inputMute } from '@/modules/voice-clone/microphone';
import { CloneService } from '@/modules/voice-clone/service';
import { requestArk } from '@/modules/voice-clone/bridge';
import { systemSecretCodec } from '@/modules/settings/secrets';
import { IPC_CHANNELS } from '@soundripple/shared';
import { getSettings, SettingsError } from '@/modules/settings';
import { VoiceMedia } from '@/modules/settings/voice-media';
import type { WorkspaceManager } from '@/modules/workspace/manager';
import { handleRendererRequest } from './handle-renderer-request';

/** 页面不接收外部资源地址，也不能传入本地文件路径。 */
export const registerVoiceHandlers = (workspace: WorkspaceManager): void => {
  let media: VoiceMedia | undefined;
  let clones: CloneService | undefined;
  const cloneService = (): CloneService =>
    (clones ??= new CloneService(workspace, getSettings().service, systemSecretCodec, requestArk));

  handleRendererRequest(
    IPC_CHANNELS.VOICES_MICROPHONE,
    async (_win, device?: { label: string; defaultInput: boolean }) => {
      if (process.platform !== 'win32' && process.platform !== 'darwin') return 'unknown';
      if (device)
        return typeof device.label === 'string' && device.label.length <= 512
          ? inputMute(device.label, device.defaultInput === true)
          : 'unknown';
      const state = systemPreferences.getMediaAccessStatus('microphone');
      if (process.platform === 'darwin' && state === 'not-determined')
        return (await systemPreferences.askForMediaAccess('microphone')) ? 'granted' : 'denied';
      return state;
    }
  );
  handleRendererRequest(IPC_CHANNELS.VOICES_CLONE, async (_win, command: unknown) => {
    try {
      return await cloneService().run(command);
    } catch (error) {
      if (error instanceof SettingsError) throw Object.assign(error, { code: 'VOICE_CLONE_INVALID_REQUEST' });
      throw Object.assign(new Error('无法读取克隆音色，请检查工作目录。'), { code: 'VOICE_CLONE_UNAVAILABLE' });
    }
  });
  handleRendererRequest(IPC_CHANNELS.VOICES_LIST, () => {
    try {
      return getSettings().service.speakers();
    } catch {
      throw new Error('无法读取本地音色目录。');
    }
  });
  handleRendererRequest(IPC_CHANNELS.VOICES_MEDIA, async (_win, id: string, kind: 'avatar' | 'sample' | 'source') => {
    try {
      if (typeof id === 'string' && id.startsWith('clone:') && kind !== 'avatar')
        return await cloneService().media(id, kind);
      if (kind === 'source') throw new SettingsError('原声不可用。');
      const { db, service } = getSettings();
      media ??= new VoiceMedia(db, service, workspace);
      return await media.read(id, kind);
    } catch (error) {
      if (error instanceof SettingsError) throw error;
      return Promise.reject(new Error('下载官方资源失败，请检查网络和代理。'));
    }
  });
};
