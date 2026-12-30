import { geminiApiRoot, getThinkingCapability } from '@soundripple/shared';
import { Agent, ProxyAgent, request } from 'undici';
import { z } from 'zod';
import type { ChatConnection, DirectorMessages } from '@/types';

const REQUEST_TIMEOUT = 300_000;
const RESPONSE_LIMIT = 2 * 1024 * 1024;

// 上游异常对象可能带有地址、密钥和响应片段，离开请求层时只保留固定分类。
const requestError = (error: unknown, timedOut: boolean): Error => {
  if (timedOut) return new Error('DIRECTOR_TIMEOUT');
  if (error instanceof SyntaxError) return new Error('DIRECTOR_RESPONSE');
  if (error instanceof Error && /^DIRECTOR_(CONFIG|AUTH|RATE|LIMIT|TIMEOUT|RESPONSE)$/.test(error.message))
    return new Error(error.message);
  return new Error('DIRECTOR_NETWORK');
};

/**
 * 仅读取完整回答。拒绝截断、拒答、工具调用和多候选结果，思考过程不进入台词校验。
 */
const responseText = {
  chat: z
    .object({
      choices: z.tuple([
        z.object({
          finish_reason: z.literal('stop'),
          message: z.object({ content: z.string(), refusal: z.null().optional(), tool_calls: z.null().optional() }),
        }),
      ]),
    })
    .transform(({ choices }) => choices[0].message.content),
  openai: z
    .object({
      status: z.literal('completed'),
      output: z.array(
        z.discriminatedUnion('type', [
          z.object({ type: z.literal('reasoning') }),
          z.object({
            type: z.literal('message'),
            status: z.literal('completed'),
            content: z.array(z.object({ type: z.literal('output_text'), text: z.string() })),
          }),
        ])
      ),
    })
    .transform(({ output }) =>
      output.flatMap((item) => (item.type === 'message' ? item.content.map((part) => part.text) : [])).join('')
    ),
  anthropic: z
    .object({
      stop_reason: z.literal('end_turn'),
      content: z.array(
        z.union([
          z.object({ type: z.literal('text'), text: z.string() }),
          z.object({ type: z.enum(['thinking', 'redacted_thinking']) }),
        ])
      ),
    })
    .transform(({ content }) => content.map((part) => (part.type === 'text' ? part.text : '')).join('')),
  gemini: z
    .object({
      candidates: z.tuple([
        z.object({
          finishReason: z.literal('STOP'),
          content: z.object({ parts: z.array(z.object({ text: z.string(), thought: z.boolean().optional() })) }),
        }),
      ]),
    })
    .transform(({ candidates }) =>
      candidates[0].content.parts
        .filter((part) => !part.thought)
        .map((part) => part.text)
        .join('')
    ),
};

/**
 * 设置服务已经限定了目标地址、凭据和代理。模型名只识别已配置的思考档位，
 * 不为自定义兼容端点附加厂商特有的请求参数。
 */
const buildRequest = (config: ChatConnection, { system, user }: DirectorMessages) => {
  const { provider, model, apiKey, baseUrl, effort } = config;
  const levels = getThinkingCapability(provider, model).levels;
  if (effort && !levels.includes(effort)) throw new Error('DIRECTOR_CONFIG');
  if (provider === 'gemini') {
    const name = model.replace(/^models\//, '');
    if (!/^[a-zA-Z0-9][\w.-]*$/.test(name)) throw new Error('DIRECTOR_CONFIG');
    // 沿用原项目的 2.5 三档预算，3 系列改用原生档位。
    const thinkingConfig = !effort
      ? undefined
      : name.startsWith('gemini-2.5-')
        ? { thinkingBudget: effort === 'high' ? 8192 : effort === 'medium' ? 4096 : 1024 }
        : { thinkingLevel: effort.toUpperCase() };
    return {
      url: geminiApiRoot(baseUrl) + '/models/' + name + ':generateContent',
      headers: { 'x-goog-api-key': apiKey },
      data: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', thinkingConfig },
      },
      schema: responseText.gemini,
    };
  }
  if (provider === 'anthropic') {
    return {
      url: baseUrl + '/messages',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      data: {
        model,
        system,
        messages: [{ role: 'user', content: user }],
        max_tokens: 8192,
        output_config: effort ? { effort } : undefined,
      },
      schema: responseText.anthropic,
    };
  }
  const headers = { authorization: 'Bearer ' + apiKey };
  if (provider === 'openai') {
    return {
      url: baseUrl + '/responses',
      headers,
      data: { model, instructions: system, input: user, store: false, reasoning: effort ? { effort } : undefined },
      schema: responseText.openai,
    };
  }
  const thinking = effort === 'off' || effort === 'on' ? { type: effort === 'on' ? 'enabled' : 'disabled' } : undefined;
  return {
    url: baseUrl + '/chat/completions',
    headers,
    data: {
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      thinking,
      reasoning_effort: thinking ? undefined : (effort ?? undefined),
      response_format:
        levels.length && (provider === 'deepseek' || provider === 'doubao') ? { type: 'json_object' } : undefined,
    },
    schema: responseText.chat,
  };
};

/**
 * 每次提议或复核只提交一份纯文本请求，不重试、不跟随重定向。
 * 仅返回模型的回答文本或固定错误码，任何上游错误正文都不离开编导进程。
 */
export const askText = async (config: ChatConnection, messages: DirectorMessages): Promise<string> => {
  const { url, headers, data, schema } = buildRequest(config, messages);
  const dispatcher = config.proxyUrl ? new ProxyAgent(config.proxyUrl) : new Agent();
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT);
  try {
    const response = await request(url, {
      method: 'POST',
      dispatcher,
      headers: { ...headers, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(data),
      signal,
    });
    const status = response.statusCode;
    if (status !== 200) await response.body.dump({ signal, limit: 8192 });
    if (status === 401 || status === 403) throw new Error('DIRECTOR_AUTH');
    if (status === 429) throw new Error('DIRECTOR_RATE');
    if (status === 413) throw new Error('DIRECTOR_LIMIT');
    if (status === 408 || status === 504) throw new Error('DIRECTOR_TIMEOUT');
    if (status >= 500) throw new Error('DIRECTOR_NETWORK');
    if (status !== 200) throw new Error('DIRECTOR_CONFIG');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > RESPONSE_LIMIT) throw new Error('DIRECTOR_LIMIT');
      chunks.push(chunk);
    }
    const result = schema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (!result.success || !result.data.trim()) throw new Error('DIRECTOR_RESPONSE');
    return result.data;
  } catch (error) {
    throw requestError(error, signal.aborted);
  } finally {
    await dispatcher.destroy();
  }
};
