import { createHash, createHmac } from 'node:crypto';
import { Agent, ProxyAgent, request } from 'undici';
import { z } from 'zod';
import type { ArkSpeechDraft } from '@soundripple/shared';
import type { ArkSpeakerLinks } from '@/types';
import { SettingsError } from './validation';

const ARK_AVATAR_BASE =
  'https://lf3-static.bytednsdoc.com/obj/eden-cn/lm_hz_ihsph/ljhwZthlaukjlkulzlp/portal/bigtts/avatar/';
/**
 * 仅发布官方目录的静态 PNG，排除签名、重定向参数和目录外路径。
 */
export function arkAvatarUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith(ARK_AVATAR_BASE) || value.length > 1024 || !URL.canParse(value))
    return;
  const url = new URL(value);
  if (url.href.startsWith(ARK_AVATAR_BASE) && /^[^/\\?#]+\.png$/i.test(url.href.slice(ARK_AVATAR_BASE.length)))
    return url.href;
}

/**
 * 只接受官方静态音频地址，不保存签名、凭据或用户指定的网关。
 */
export function sampleUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 1024 || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash) return;
  if (!/^(?:lf\d+-static\.bytednsdoc\.com|portal\.volccdn\.com|lf\d+-static\.volccdn\.com)$/u.test(url.hostname))
    return;
  return url.href;
}

const host = 'open.volcengineapi.com';
const query = 'Action=ListSpeakers&Version=2025-05-20';
const region = 'cn-beijing';
const service = 'speech_saas_prod';
const limit = 30;
const pageSchema = z.object({
  Total: z.number().int().positive().max(10000),
  Speakers: z
    .array(
      z.object({
        VoiceType: z.string().min(1),
        Name: z.string().nullish(),
        Age: z.string().nullish(),
        Gender: z.string().nullish(),
        Description: z.string().nullish(),
        Categories: z
          .array(z.object({ Categories: z.array(z.string()).nullish() }))
          .nullish()
          .catch([]),
        Avatar: z.string().nullish(),
        TrialURL: z.string().nullish(),
        ShortTrialURL: z.string().nullish(),
      })
    )
    .min(1),
});

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * 仅签名固定的 ListSpeakers 请求，遵循火山 OpenAPI V4 的字段顺序。
 */
function headersFor(keys: NonNullable<ArkSpeechDraft['accessKeys']>, body: string) {
  const time = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = time.slice(0, 8);
  const digest = hash(body);
  const fields = 'host;x-content-sha256;x-date';
  const headers = 'host:' + host + '\nx-content-sha256:' + digest + '\nx-date:' + time + '\n';
  const canonical = ['POST', '/', query, headers, fields, digest].join('\n');
  const parts = [date, region, service, 'request'];
  const scope = parts.join('/');
  let key: string | Buffer = keys.secretAccessKey;
  for (const part of parts) key = createHmac('sha256', key).update(part).digest();
  const signed = ['HMAC-SHA256', time, scope, hash(canonical)].join('\n');
  const signature = createHmac('sha256', key).update(signed).digest('hex');
  return {
    'content-type': 'application/json; charset=UTF-8',
    'x-content-sha256': digest,
    'x-date': time,
    authorization:
      'HMAC-SHA256 Credential=' +
      keys.accessKeyId +
      '/' +
      scope +
      ', SignedHeaders=' +
      fields +
      ', Signature=' +
      signature,
  };
}

/**
 * 不传 VoiceTypes，按 Total 拉取全量，缺页或重复页不覆盖旧目录。
 */
export async function fetchArkSpeakers(
  keys: NonNullable<ArkSpeechDraft['accessKeys']>,
  proxy: string | null,
  signal: AbortSignal
): Promise<Map<string, ArkSpeakerLinks>> {
  const maxResponseSize = 4 * 1024 * 1024;
  const dispatcher = proxy ? new ProxyAgent({ uri: proxy, maxResponseSize }) : new Agent({ maxResponseSize });
  const rows = new Map<string, ArkSpeakerLinks>();
  const seen = new Set<string>();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
  let total = 0;
  try {
    for (let page = 1; ; page++) {
      deadline.throwIfAborted();
      const body = JSON.stringify({ ResourceIDs: ['seed-tts-2.0'], Page: page, Limit: limit });
      const response = await request('https://' + host + '/?' + query, {
        method: 'POST',
        body,
        headers: headersFor(keys, body),
        dispatcher,
        signal: AbortSignal.any([deadline, AbortSignal.timeout(15000)]),
      });
      const data = z
        .object({
          ResponseMetadata: z.object({ Error: z.object({ Code: z.string() }).nullish() }).optional(),
          Result: pageSchema.optional(),
        })
        .safeParse(await response.body.json().catch(() => null));
      const code = data.success && data.data.ResponseMetadata?.Error?.Code;
      if (
        response.statusCode === 401 ||
        response.statusCode === 403 ||
        (code && /Access|Auth|Sign|Permission|Forbidden|Key/i.test(code))
      )
        throw new SettingsError('火山拒绝查询，请核对 AK/SK、系统时间和 ListSpeakers 权限。');
      if (response.statusCode !== 200 || code || !data.success || !data.data.Result)
        throw new SettingsError('火山未返回有效的 2.0 音色列表，请检查豆包语音服务和查询权限。');
      const result = data.data.Result;
      if (total && total !== result.Total) throw new SettingsError('火山音色数量已变化，请重新同步。');
      total = result.Total;
      for (const speaker of result.Speakers) {
        if (seen.has(speaker.VoiceType)) throw new SettingsError('火山返回重复的音色，请重新同步。');
        seen.add(speaker.VoiceType);
        if (!/^[a-zA-Z0-9_-]{1,160}$/.test(speaker.VoiceType))
          throw new SettingsError('音色标识格式异常，请重新同步。');
        const labels = speaker.Categories?.flatMap((group) => group.Categories ?? []) ?? [];
        rows.set('ark:' + speaker.VoiceType, {
          profile: {
            name: speaker.Name?.trim() || speaker.VoiceType,
            age: speaker.Age?.trim() ?? '',
            gender: speaker.Gender?.trim() ?? '',
            style: speaker.Description?.trim() || [...new Set(labels)].join(' · '),
          },
          sampleUrl: sampleUrl(speaker.ShortTrialURL) ?? sampleUrl(speaker.TrialURL) ?? null,
          avatarUrl: arkAvatarUrl(speaker.Avatar) ?? null,
        });
      }
      if (seen.size === total) break;
      if (seen.size > total || page >= Math.ceil(total / limit))
        throw new SettingsError('音色列表不完整，请重新同步。');
    }
    if (![...rows.values()].some((row) => row.sampleUrl))
      throw new SettingsError('没有匹配到可用的官方试听地址，请检查音色版本和链接格式。');
    return rows;
  } catch (error) {
    if (error instanceof SettingsError) throw error;
    throw new SettingsError('同步火山音色失败，请检查网络与代理后重试。');
  } finally {
    await dispatcher.destroy();
  }
}
