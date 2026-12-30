import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getInputProbePath } from '@/utils';

const probe = promisify(execFile);

/** 设备名有歧义时不猜测静音状态。原生工具不接收页面参数，也不能修改设备。 */
export const inputMute = async (label: string, defaultInput: boolean): Promise<string> => {
  try {
    const { stdout } = await probe(getInputProbePath(), [], { windowsHide: true, timeout: 3000, maxBuffer: 65536 });
    const matches = stdout
      .trim()
      .split(/\r?\n/)
      .flatMap((row) => {
        const [primary, muted, encoded] = row.split(' ');
        if (!encoded || !['0', '1'].includes(muted)) return [];
        const name = Buffer.from(encoded, 'base64').toString('utf8');
        const exact = label === name || label.endsWith(' - ' + name);
        return exact && (!defaultInput || primary === '1') ? [muted] : [];
      });
    return matches.length === 1 ? (matches[0] === '1' ? 'muted' : 'unmuted') : 'unknown';
  } catch {
    return 'unknown';
  }
};
