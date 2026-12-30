import { utilityProcess } from 'electron';
import { join } from 'node:path';
import type { ArkCommand, ArkReply, RecordingConnection } from '@/types';

/** 密钥只经内部消息传递，一次任务结束即退出，不写入命令行、环境或日志。 */
export const requestArk = (command: ArkCommand, connection: RecordingConnection): Promise<ArkReply> =>
  new Promise((resolve) => {
    const child = utilityProcess.fork(join(__dirname, 'worker.js'), [], {
      serviceName: 'SoundRipple Voice',
      stdio: 'ignore',
    });
    const stop = (): void => {
      resolve({ error: '请求中断，结果未知。请核对后继续。' });
      child.kill();
    };
    const timer = setTimeout(stop, 930000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve({ error: '方舟连接已中断，请先核对请求结果。' });
    });
    child.once('message', (reply: ArkReply) => {
      clearTimeout(timer);
      resolve(reply);
      child.kill();
    });
    child.postMessage({
      command,
      apiKey: command.action === 'download' ? '' : connection.apiKey,
      proxy: connection.proxyUrl,
    });
  });
