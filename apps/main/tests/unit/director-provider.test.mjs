import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { askText } from '../../dist/agent/providers/text.js';

const messages = { system: '只输出 JSON', user: '一段合成短稿' };
const text = '{"lines":[]}';
const chat = { choices: [{ finish_reason: 'stop', message: { content: text } }] };

// 仅绑定本机随机端口。保留收到的请求，核对失败、重定向和无效响应均未触发重发。
const mock = async (t) => {
  const calls = [];
  let next;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString()) });
    res.writeHead(next.status, next.status === 307 ? { location: '/secret' } : {});
    res.end(typeof next.body === 'string' ? next.body : JSON.stringify(next.body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const send = (config, body = chat, status = 200) => {
    next = { body, status };
    return askText(
      {
        baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
        provider: 'custom',
        model: 'example',
        apiKey: 'local-test',
        proxyUrl: null,
        ...config,
      },
      messages
    );
  };
  return { calls, send };
};

test('编导仅请求选定文本接口，兼容服务保留用户指定的档位和模型', async (t) => {
  const { calls, send } = await mock(t);
  const cases = [
    ['deepseek', 'deepseek-flash', 'off'],
    ['deepseek', 'deepseek-flash', 'max'],
    ['deepseek', 'deepseek-flash', null],
    ['kimi', 'kimi-k3', 'high'],
    ['doubao', 'doubao-seed-2-2-turbo-261215', 'low'],
    ['glm', 'glm-5.3-flash', 'max'],
    ['minimax', 'MiniMax-M3.1-Flash', 'medium'],
    ['custom', 'local', null],
  ];
  for (const [provider, model, effort] of cases) {
    assert.equal(await send({ provider, model, effort }), text);
    const { url, headers, body } = calls.at(-1);
    assert.equal(url, '/v1/chat/completions');
    assert.equal(headers.authorization, 'Bearer local-test');
    assert.equal(body.model, model);
    assert.deepEqual(body.messages, [
      { role: 'system', content: messages.system },
      { role: 'user', content: messages.user },
    ]);
    if (effort === 'off') assert.deepEqual(body.thinking, { type: 'disabled' });
    else assert.equal(body.reasoning_effort, effort ?? undefined);
    if (provider === 'custom') assert.deepEqual(Object.keys(body), ['model', 'messages']);
  }
  assert.equal(calls.length, cases.length);
});

test('Gemini、Claude、OpenAI 使用各自的原生请求，只读取完整回答', async (t) => {
  const { calls, send } = await mock(t);
  const gemini = {
    candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: '忽略' }, { text }] } }],
  };
  const claude = { stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text }] };
  const openai = {
    status: 'completed',
    output: [{ type: 'reasoning' }, { type: 'message', status: 'completed', content: [{ type: 'output_text', text }] }],
  };
  assert.equal(await send({ provider: 'gemini', model: 'models/gemini-test' }, gemini), text);
  assert.equal(await send({ provider: 'anthropic' }, claude), text);
  assert.equal(await send({ provider: 'openai' }, openai), text);
  assert.deepEqual(
    calls.map((call) => call.url),
    ['/v1/models/gemini-test:generateContent', '/v1/messages', '/v1/responses']
  );
  assert.equal(calls[0].headers['x-goog-api-key'], 'local-test');
  assert.equal(calls[0].body.contents[0].parts[0].text, messages.user);
  assert.equal(calls[1].headers['x-api-key'], 'local-test');
  assert.equal(calls[1].body.system, messages.system);
  assert.equal(calls[2].body.store, false);
  assert.equal(calls[2].body.input, messages.user);
  await assert.rejects(send({ provider: 'gemini', model: '../other' }), { message: 'DIRECTOR_CONFIG' });
  assert.equal(calls.length, 3);
});

test('编导拒绝跳转、截断和异常响应，不重发也不转发上游正文', async (t) => {
  const { calls, send } = await mock(t);
  const failures = [
    [307, 'CONFIG'],
    [401, 'AUTH'],
    [429, 'RATE'],
    [504, 'TIMEOUT'],
    [503, 'NETWORK'],
    [200, 'RESPONSE'],
    [200, 'RESPONSE', { choices: [{ finish_reason: 'length', message: { content: text } }] }],
    [200, 'LIMIT', 'a'.repeat(2 * 1024 * 1024 + 1)],
  ];
  for (const [status, code, body = '上游错误信息，含原稿及敏感参数'] of failures) {
    await assert.rejects(send({}, body, status), { message: 'DIRECTOR_' + code });
  }
  assert.equal(calls.length, failures.length);
});
