import { utilityProcess } from 'electron';
import { join } from 'node:path';
import { z } from 'zod';
import type { RecordingInput, RecordingProvider } from '@/types';
import { systemSecretCodec } from '../settings/secrets';
import type { SettingsService } from '../settings/service';
import { resolveProxy } from '../settings/validation';
import type { requestRecording } from './provider-worker';
import { RecordingFailure } from './failure';

const LINK_LIFETIME = 24 * 60 * 60 * 1000;
const receipt = z.object({
  scope: z.string(),
  expiresAt: z.int().positive(),
  url: z.string().min(1).max(16384),
  subtitle: z.string().max(16384).optional(),
});
const result = z.object({
  id: z.string().regex(/^[\w.:-]{1,180}$/u),
  error: z.null().optional(),
  content: z.object({
    audios: z.array(receipt.pick({ url: true })).length(1),
    subtitles: z.array(z.object({ format: z.string(), url: z.string().max(16384) })).catch([]),
  }),
  usage: z.object({ duration_ms: z.int().positive().max(360000) }),
});

// 最后一次检查放在子进程就绪后，覆盖等待解密和启动期间切换账号、刷新目录的情况。
const canSend = (service: SettingsService, input: RecordingInput): boolean => {
  if (!input.scope || service.voiceScope() !== input.scope) return false;
  if (input.action === 'download') return true;
  const { text, references } = input;
  if (!text.trim() || Array.from(text).length > 10000 || !references.length || references.length > 6) return false;
  return references.every((url) => {
    if (/^file:\/\/file-v-[\w-]{1,160}$/u.test(url)) return true;
    const speaker = /^speaker:\/\/([\w-]{1,160})$/u.exec(url);
    if (!speaker) return false;
    const id = 'ark:' + speaker[1];
    return service.speakers(id).voices.some((voice) => voice.id === id);
  });
};

const startProcess = (): Electron.UtilityProcess =>
  utilityProcess.fork(join(__dirname, 'provider-worker.js'), [], { stdio: 'ignore', serviceName: 'SoundRipple 录制' });

// 子进程退出、传输中断和超时都不能证明服务端未受理。只在尚未投递时区分本地配置错误。
const send = (
  fork: typeof startProcess,
  validate: () => boolean,
  job: Parameters<typeof requestRecording>[0],
  signal: AbortSignal
): ReturnType<typeof requestRecording> =>
  new Promise((resolve, reject) => {
    const download = job.action === 'download';
    let failure = download ? 'RECORDING_DOWNLOAD' : 'RECORDING_CONFIG';
    if (signal.aborted) return reject(new Error(failure));
    let child: Electron.UtilityProcess;
    try {
      child = fork();
    } catch {
      return reject(new Error(failure));
    }
    let settled = false;
    const finish = (reply?: Awaited<ReturnType<typeof requestRecording>>, timedOut = false): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (child.pid !== undefined) child.kill();
      if (reply) resolve(reply);
      else if (failure === 'RECEIPT_UNKNOWN' || download)
        reject(new RecordingFailure(failure, { action: job.action, kind: timedOut ? 'timeout' : 'interrupted' }));
      else reject(new Error(failure));
    };
    const stop = (): void => finish();
    const timer = setTimeout(() => finish(undefined, true), download ? 210_000 : 930_000);
    signal.addEventListener('abort', stop, { once: true });
    child.once('error', stop);
    child.once('exit', stop);
    child.once('message', finish);
    child.once('spawn', () => {
      if (settled) return child.kill();
      try {
        if (!validate()) {
          failure = 'VOICE_CHANGED';
          return stop();
        }
        if (!download) failure = 'RECEIPT_UNKNOWN';
        child.postMessage(job);
      } catch {
        stop();
      }
    });
  });

/**
 * 工作区只持有请求号、原始用量和系统密钥库加密的回执。每个新录段单独取当前语音配置。
 * 下载仅解封原回执，失败不回退到生成。生成已派发后优先保存结果，不因配置变化丢弃核账信息。
 */
export const createRecordingProvider =
  (service: SettingsService, codec = systemSecretCodec, fork = startProcess): RecordingProvider =>
  async (input, signal) => {
    const validate = () => canSend(service, input);
    if (input.action === 'download') {
      let saved: z.infer<typeof receipt>;
      let proxy: string | null;
      try {
        saved = receipt.parse(JSON.parse(await codec.decrypt(Buffer.from(input.receipt, 'base64'))));
        const { ark, globalProxyUrl } = service.mediaPreferences();
        proxy = resolveProxy(ark, globalProxyUrl);
      } catch {
        throw new Error('RECORDING_DOWNLOAD');
      }
      if (saved.scope !== input.scope) throw new Error('VOICE_CHANGED');
      if (saved.expiresAt <= Date.now()) throw new Error('RECORDING_EXPIRED');
      const response = await send(fork, validate, { action: 'download', url: saved.url, proxy }, signal);
      if (response.status !== 200 || !(response.body instanceof Uint8Array))
        throw new RecordingFailure(
          response.status === 410 ? 'RECORDING_EXPIRED' : 'RECORDING_DOWNLOAD',
          response.diagnostic ?? { action: 'download', kind: 'network' }
        );

      // 字幕是可选产物。短时限单独下载，过期或传输失败均不重发录制。
      if (saved.subtitle && !signal.aborted) {
        const reply = await send(
          fork,
          validate,
          { action: 'download', url: saved.subtitle, subtitle: true, proxy },
          signal
        ).catch(() => undefined);
        if (reply?.status === 200 && typeof reply.body === 'string')
          return { audio: response.body, subtitles: reply.body };
      }
      return { audio: response.body };
    }

    const connection = await service.recordingConnection().catch(() => {
      throw new Error('RECORDING_CONFIG');
    });
    if (connection.accountScope !== input.scope) throw new Error('VOICE_CHANGED');
    const response = await send(
      fork,
      validate,
      {
        action: 'generate',
        apiKey: connection.apiKey,
        proxy: connection.proxyUrl,
        text: input.text,
        references: input.references,
      },
      signal
    );
    const diagnostic = response.diagnostic ?? { action: 'generate', kind: 'network' };
    if (response.status === 401 || response.status === 403) throw new RecordingFailure('RECORDING_AUTH', diagnostic);
    const parsed = result.safeParse(response.body);
    if (response.status !== 200 || !parsed.success) throw new RecordingFailure('RECEIPT_UNKNOWN', diagnostic);
    const { id, content, usage } = parsed.data;
    try {
      const saved = {
        scope: input.scope,
        expiresAt: Date.now() + LINK_LIFETIME,
        url: content.audios[0].url,
        subtitle: content.subtitles.find((item) => item.format === 'srt')?.url,
      };
      const encrypted = await codec.encrypt(JSON.stringify(saved));
      return { requestId: id, durationMs: usage.duration_ms, receipt: encrypted.toString('base64') };
    } catch {
      throw new RecordingFailure('RECEIPT_UNKNOWN', { ...diagnostic, kind: 'encryption' });
    }
  };
