import { callArk } from './ark';
import type { ArkCommand } from '@/types';

process.parentPort.once(
  'message',
  async ({ data }: { data: { command: ArkCommand; apiKey: string; proxy: string | null } }) => {
    try {
      process.parentPort.postMessage(await callArk(data.command, data.apiKey, data.proxy));
    } catch {
      process.parentPort.postMessage({ error: '无法连接方舟服务，请检查网络设置。' });
    }
  }
);
