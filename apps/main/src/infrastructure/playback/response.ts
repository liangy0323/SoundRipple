import { lstat, open } from 'node:fs/promises';
import { Readable } from 'node:stream';

// Chromium 的拖动请求使用单个字节范围。只允许成片标识进入工作区查询，不解析来自窗口的文件路径。
const MASTER_URL = /^soundripple:\/\/master\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/;

const parseRange = (header: string | null, size: number) => {
  if (!header) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const first = Number(match[1]);
  const last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return;
  const start = match[1] ? first : Math.max(size - last, 0);
  const end = match[1] && match[2] ? Math.min(last, size - 1) : size - 1;
  if (start <= end) return { start, end };
};

/**
 * 工作区核验成片后按播放器所需范围读取，只向窗口交付音频字节。中途取消时关闭文件句柄，
 * 无效标识、缺失文件和不可达的工作区统一返回空响应，避免暴露本机路径。
 */
export const playbackResponse = async (
  request: Request,
  locate: (id: string) => Promise<{ path: string; size: number }>
): Promise<Response> => {
  const match = MASTER_URL.exec(request.url);
  if (!match || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 });
  try {
    const { path, size } = await locate(match[1]);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size !== size) throw new Error('成片不可用');
    const range = request.headers.get('range');
    const requested = parseRange(range, size);
    if (!requested) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    const { start, end } = requested;
    const headers = new Headers({
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Type': 'audio/wav',
      'Content-Length': String(end - start + 1),
      'X-Content-Type-Options': 'nosniff',
    });
    if (range) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    const options = { status: range ? 206 : 200, headers };
    if (request.method === 'HEAD') return new Response(null, options);
    const file = await open(path, 'r');
    try {
      const current = await file.stat();
      if (current.dev !== stat.dev || current.ino !== stat.ino || current.size !== size) throw new Error('成片已变化');
      request.signal.throwIfAborted();
      const stream = file.createReadStream({ start, end, signal: request.signal });
      return new Response(Readable.toWeb(stream, { strategy: { highWaterMark: 1 } }), options);
    } catch (error) {
      await file.close();
      throw error;
    }
  } catch {
    return new Response(null, { status: 404 });
  }
};
