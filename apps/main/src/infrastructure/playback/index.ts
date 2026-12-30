import { protocol, session } from 'electron';
import { getMainWindow } from '@/infrastructure/window';
import { DEV_RENDERER_URL, isDev, isTrustedRendererUrl } from '@/utils';
import { playbackResponse } from './response';

/**
 * 主实例在就绪前注册一次。仅开放本地音频流，不绕开渲染页面的内容安全策略。
 */
export const registerPlaybackScheme = (): void => {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'soundripple', privileges: { standard: true, secure: true, stream: true } },
  ]);
};

/**
 * 与工作区共用默认会话。生产入口的媒体请求没有 referrer，须核对实际窗口、顶层帧与发起来源。
 * 关闭工作台后重新打开时仍使用同一协议处理器，每次请求重新获取当前窗口和成片。
 */
export const registerPlayback = (locate: Parameters<typeof playbackResponse>[1]): void => {
  const origin = isDev() ? new URL(DEV_RENDERER_URL).origin : 'file://';
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['soundripple://master/*'] }, (request, reply) => {
    const win = getMainWindow();
    const trusted =
      win &&
      !win.isDestroyed() &&
      !win.webContents.isDestroyed() &&
      request.resourceType === 'media' &&
      request.initiatorOrigin === origin &&
      request.webContentsId === win.webContents.id &&
      request.frame === win.webContents.mainFrame &&
      isTrustedRendererUrl(request.frame.url);
    reply({ cancel: !trusted });
  });
  protocol.handle('soundripple', (request) => playbackResponse(request, locate));
};
