import { Agent, ProxyAgent, request } from 'undici';
import type { RecordingDiagnostic } from '@soundripple/shared';
import { responseDiagnostic } from './failure';

const GENERATE = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations';
const MAX_AUDIO_BYTES = 80_000_000;

// 只接受方舟北京地域的签名产物，不向任意主机或重定向地址发送请求。
const downloadTarget = (raw: string): URL => {
  const target = new URL(raw);
  if (
    target.protocol !== 'https:' ||
    target.port ||
    target.username ||
    target.password ||
    target.hash ||
    !/^ark-[a-z0-9-]+\.tos-cn-beijing\.volces\.com$/u.test(target.hostname)
  )
    throw new Error('RECORDING_DOWNLOAD');
  return target;
};

/**
 * 每个隔离进程仅执行一次生成或下载，不跟随重定向，不重试付费请求。
 * 引用次序和编排时的 @音频编号一致。下载进程只接收临时地址和代理，不接收方舟密钥。
 * 网络层只校验传输和容器头，完整音频由工作区验收后发布。
 */
export const requestRecording = async (
  job: { proxy: string | null } & (
    | { action: 'generate'; apiKey: string; text: string; references: string[] }
    | { action: 'download'; url: string; subtitle?: boolean }
  ),
  perform = request
): Promise<{ status: number; body?: unknown; diagnostic?: RecordingDiagnostic }> => {
  const download = job.action === 'download';
  const timeout = download ? (job.subtitle ? 12_000 : 180_000) : 900_000;
  const options = { maxResponseSize: download && !job.subtitle ? MAX_AUDIO_BYTES : 1_000_000, connectTimeout: 15_000 };
  const dispatcher = job.proxy ? new ProxyAgent({ ...options, uri: job.proxy }) : new Agent(options);
  let received: RecordingDiagnostic | undefined;
  try {
    const init = {
      dispatcher,
      idempotent: false,
      headersTimeout: timeout,
      bodyTimeout: timeout,
      signal: AbortSignal.timeout(timeout),
    };
    const {
      statusCode: status,
      body,
      headers,
    } = download
      ? await perform(downloadTarget(job.url), { ...init, method: 'GET' })
      : await perform(GENERATE, {
          ...init,
          method: 'POST',
          headers: { authorization: 'Bearer ' + job.apiKey, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: 'doubao-seed-audio-1-5-261128',
            content: [
              { type: 'text', text: job.text },
              ...job.references.map((url) => ({ type: 'audio_url', role: 'reference_audio', audio_url: { url } })),
            ],
            include: ['subtitles.srt'],
            output_format: 'wav',
            audio_config: { sample_rate: 48000 },
          }),
        });
    const requestId = headers?.['x-request-id'] ?? headers?.['x-tt-logid'];
    received = responseDiagnostic(job.action, status, undefined, requestId);
    if (!download) {
      let data: unknown;
      try {
        data = await body.json();
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      const diagnostic = responseDiagnostic(job.action, status, data, requestId);
      // 错误正文不离开隔离进程。HTTP 200 也可能缺失成功回执。
      if (diagnostic.kind === 'service') return { status, diagnostic };
      return { status, body: data, diagnostic };
    }
    if (status !== 200) {
      await body.dump({ limit: 4096 });
      return { status, diagnostic: received };
    }
    const wave = Buffer.from(await body.arrayBuffer());
    if (job.subtitle) return { status, body: wave.toString('utf8') };
    if (
      wave.length <= 44 ||
      wave.length > MAX_AUDIO_BYTES ||
      wave.toString('ascii', 0, 4) !== 'RIFF' ||
      wave.toString('ascii', 8, 12) !== 'WAVE'
    )
      return { status, diagnostic: received };
    return { status, body: wave };
  } catch (error) {
    const timeoutError =
      error instanceof Error &&
      (error.name === 'TimeoutError' ||
        ('code' in error &&
          ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'].includes(String(error.code))));
    // 即使响应体传输中断，也保留已经收到的 HTTP 状态和请求号。
    if (received?.statusCode && received.statusCode !== 200)
      return { status: received.statusCode, diagnostic: received };
    return {
      status: received?.statusCode ?? 0,
      diagnostic: { ...received, action: job.action, kind: timeoutError ? 'timeout' : 'network' },
    };
  } finally {
    await dispatcher.destroy();
  }
};

// 异常正文可能包含原稿或签名地址。只回传无法确认结果的状态。
process.parentPort?.once('message', async ({ data }) => {
  try {
    process.parentPort.postMessage(await requestRecording(data));
  } catch {
    process.parentPort.postMessage({ status: 0 });
  }
});
