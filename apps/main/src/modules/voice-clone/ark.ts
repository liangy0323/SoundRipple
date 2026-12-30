import { Agent, ProxyAgent, fetch, FormData } from 'undici';
import { z } from 'zod';
import type { ArkCommand, ArkReply } from '@/types';

const base = 'https://ark.cn-beijing.volces.com/api/v3';
const model = 'doubao-seed-audio-1-5-261128';
const fileId = z.string().regex(/^file-v-[\w-]+$/);
const voice = z.object({
  id: fileId,
  filename: z.string(),
  purpose: z.literal('voice'),
  model: z.literal(model),
  expire_at: z.literal(-1),
  status: z.enum(['active', 'processing', 'failed']),
});
const generated = z.object({
  id: z.string().min(1),
  error: z.nullish(z.null()),
  content: z.object({ audios: z.array(z.object({ url: z.string() })).min(1) }),
  usage: z.object({ duration_ms: z.number().positive() }),
});

export const trialPrompt = (line: string): string =>
  '说话人使用@音频1。只读冒号后的台词，不念角色名，不加配乐。\n说话人：' + line.trim();

/** 仅在隔离进程中请求方舟。下载音频使用独立请求，不转发鉴权头或跟随重定向。 */
export const callArk = async (command: ArkCommand, apiKey: string, proxy: string | null): Promise<ArkReply> => {
  const download = command.action === 'download';
  const options = { maxResponseSize: download ? 80_000_000 : 3_000_000, headersTimeout: 900_000, bodyTimeout: 900_000 };
  const dispatcher = proxy ? new ProxyAgent({ ...options, uri: proxy }) : new Agent(options);
  const signal = AbortSignal.timeout(command.action === 'generate' ? 900_000 : 120_000);
  const init = { redirect: 'error', dispatcher, signal } as const;
  const headers = { Authorization: 'Bearer ' + apiKey };
  try {
    if (download) {
      const url = new URL(command.url);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        !/^ark-[a-z0-9-]+\.tos-cn-beijing\.volces\.com$/.test(url.hostname)
      )
        throw new Error();
      const response = await fetch(url, init);
      if (!response.ok) throw new Error();
      const bytes = await response.arrayBuffer();
      const wav = Buffer.from(bytes);
      if (
        wav.length < 45 ||
        wav.length > options.maxResponseSize ||
        wav.toString('ascii', 0, 4) !== 'RIFF' ||
        wav.toString('ascii', 8, 12) !== 'WAVE'
      )
        throw new Error();
      return { sample: { type: 'audio/wav', bytes } };
    }
    if (command.action === 'find') {
      let after = '';
      const matches: string[] = [];
      for (let page = 0; page < 20; page++) {
        const response = await fetch(base + '/files?purpose=voice&limit=100' + after, { ...init, headers });
        if (!response.ok) throw new Error();
        const list = z
          .object({
            data: z.array(z.object({ filename: z.string() }).passthrough()),
            has_more: z.boolean(),
            last_id: z.string().nullish(),
          })
          .parse(await response.json());
        for (const item of list.data) if (item.filename === command.filename) matches.push(voice.parse(item).id);
        if (!list.has_more && !matches.length) return { missing: true };
        if (!list.has_more)
          return matches.length === 1
            ? { fileId: matches[0] }
            : { error: '暂未找到唯一匹配的注册文件。请稍后再核对，勿重复上传。' };
        if (!list.last_id) throw new Error();
        after = '&after=' + encodeURIComponent(list.last_id);
      }
      throw new Error();
    }
    if ('fileId' in command) fileId.parse(command.fileId);
    const form = new FormData();
    if (command.action === 'register') {
      form.append('purpose', 'voice');
      form.append('model', model);
      form.append('expire_at', '-1');
      form.append(
        'file',
        new File([new Uint8Array(command.sample.bytes)], command.filename, { type: command.sample.type })
      );
    }
    const response =
      command.action === 'register'
        ? await fetch(base + '/files', { ...init, method: 'POST', headers, body: form })
        : command.action === 'generate'
          ? await fetch(base + '/contents/generations', {
              ...init,
              method: 'POST',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model,
                content: [
                  { type: 'text', text: trialPrompt(command.line) },
                  { type: 'audio_url', role: 'reference_audio', audio_url: { url: 'file://' + command.fileId } },
                ],
                output_format: 'wav',
                audio_config: { sample_rate: 48000 },
              }),
            })
          : await fetch(base + '/files/' + command.fileId, {
              ...init,
              headers,
              method: command.action === 'delete' ? 'DELETE' : 'GET',
            });
    if (!response.ok) {
      const status = response.status;
      const reason =
        status === 401 || status === 403
          ? '请核对方舟密钥和项目权限。'
          : status === 429
            ? '请检查额度或稍后再试。'
            : '请检查录音、文件状态和模型权限。';
      return {
        error: '方舟请求失败（' + status + '），' + reason,
        rejected: [400, 401, 403, 413, 422, 429].includes(status),
      };
    }
    const body = await response.json();
    if (command.action === 'register') return { fileId: z.object({ id: fileId }).parse(body).id };
    if (command.action === 'generate') {
      const result = generated.parse(body);
      return { receipt: result.id, durationMs: result.usage.duration_ms, url: result.content.audios[0].url };
    }
    if (command.action === 'delete') {
      z.object({ id: z.literal(command.fileId), deleted: z.literal(true) }).parse(body);
      return {};
    }
    const result = voice.parse(body);
    if (result.id !== command.fileId || result.filename !== command.filename)
      return { error: '云端文件与本地注册记录不匹配，请核对方舟项目。' };
    return { fileId: result.id, state: result.status };
  } catch {
    return {
      error: download ? '试听下载失败，请重试下载，不需要重新生成。' : '未收到可验证的方舟回执，请检查网络及文件状态。',
    };
  } finally {
    await dispatcher.destroy();
  }
};
