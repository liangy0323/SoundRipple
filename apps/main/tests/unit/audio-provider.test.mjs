import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createRecordingProvider } from '../../dist/modules/production/provider.js';
import { requestRecording } from '../../dist/modules/production/provider-worker.js';

const segment = {
  action: 'generate',
  scope: 'project',
  text: '旁白使用@音频1，小云使用@音频2。\n小云：等我。\n旁白：门开了。',
  references: ['speaker://narrator', 'file://file-v-local'],
};
const url = 'https://ark-acg-cn-beijing.tos-cn-beijing.volces.com/test.wav?signature=private';
const response = {
  id: 'cg-test',
  usage: { duration_ms: 1200, final_duration_ms: 1310 },
  content: { audios: [{ url }] },
};

// 替换子进程和底层传输，保留完整请求编排、回执封装与下载检查，绝不连接外网。
const setup = () => {
  const calls = [];
  const jobs = [];
  const secrets = new Map();
  const service = {
    voiceScope: () => 'project',
    speakers: () => ({ voices: [{ id: 'ark:narrator' }] }),
    recordingConnection: async () => ({ accountScope: 'project', apiKey: 'local-key', proxyUrl: null }),
    mediaPreferences: () => ({ ark: { proxyMode: 'global' }, globalProxyUrl: 'http://localhost:7897' }),
  };
  const codec = {
    async encrypt(value) {
      const key = Buffer.from('local-' + secrets.size);
      secrets.set(key.toString('base64'), value);
      return key;
    },
    async decrypt(key) {
      return secrets.get(key.toString('base64'));
    },
  };
  const next = { status: 200, json: response, wave: Buffer.from('RIFFxxxxWAVE' + '0'.repeat(34)) };
  const perform = async (target, init) => {
    calls.push({ target: String(target), ...init });
    return {
      statusCode: next.status,
      headers: next.headers,
      body: {
        json: () => next.json,
        arrayBuffer: () => (String(target).includes('part.srt') ? next.subtitle : next.wave),
        dump: () => {},
      },
    };
  };
  const controller = new AbortController();
  const run = createRecordingProvider(service, codec, () => {
    const child = new EventEmitter();
    child.postMessage = (job) => {
      jobs.push(job);
      if (next.abort) controller.abort();
      requestRecording(job, perform).then(
        (reply) => child.emit('message', reply),
        () => child.emit('message', { status: 0 })
      );
    };
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const generate = (patch) => run({ ...segment, ...patch }, controller.signal);
  const download = (receipt) => run({ scope: segment.scope, action: 'download', receipt }, controller.signal);
  return { calls, jobs, next, secrets, service, generate, download, codec };
};

test('生成保持编排次序，回执仅返回密文、请求号和原始时长。下载重试不再生成', async () => {
  const { calls, jobs, next, generate, download, service } = setup();
  const saved = await generate();
  assert.deepEqual(saved, {
    requestId: 'cg-test',
    durationMs: 1200,
    receipt: Buffer.from('local-0').toString('base64'),
  });
  assert.equal(calls[0].target, 'https://ark.cn-beijing.volces.com/api/v3/contents/generations');
  assert.equal(calls[0].headers.authorization, 'Bearer local-key');
  assert.equal(calls[0].idempotent, false);
  assert.deepEqual(JSON.parse(calls[0].body), {
    model: 'doubao-seed-audio-1-5-261128',
    content: [
      { type: 'text', text: segment.text },
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: segment.references[0] } },
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: segment.references[1] } },
    ],
    output_format: 'wav',
    include: ['subtitles.srt'],
    audio_config: { sample_rate: 48000 },
  });
  service.recordingConnection = () => assert.fail('下载不需要解密语音密钥');
  next.status = 503;
  await assert.rejects(download(saved.receipt), { message: 'RECORDING_DOWNLOAD' });
  next.status = 200;
  assert.deepEqual((await download(saved.receipt)).audio, next.wave);
  assert.deepEqual(
    calls.map(({ method }) => method),
    ['POST', 'GET', 'GET']
  );
  for (const call of calls.slice(1)) {
    assert.equal(call.target, url);
    assert.equal(call.headers, undefined);
  }
  assert.deepEqual(jobs[1], { action: 'download', url, proxy: 'http://localhost:7897' });
});

test('方舟失败仅保留 HTTP、错误码和请求号，拒绝响应和异常正文进入诊断', async () => {
  const { next, generate, calls } = setup();
  next.status = 400;
  next.json = {
    error: { code: 'InputTextSensitiveContentDetected.PolicyViolation', message: url + ' Request ID: req-42.' },
  };
  await assert.rejects(generate(), (error) => {
    assert.equal(error.message, 'RECEIPT_UNKNOWN');
    assert.deepEqual(error.diagnostic, {
      action: 'generate',
      kind: 'service',
      statusCode: 400,
      errorCode: 'InputTextSensitiveContentDetected.PolicyViolation',
      requestId: 'req-42',
    });
    return true;
  });
  next.headers = { 'x-request-id': 'req-header' };
  next.status = 403;
  next.json = { error: { code: 'AccountOverdueError', message: '私密台词 Request id: req-other' } };
  await assert.rejects(generate(), {
    message: 'RECORDING_AUTH',
    diagnostic: {
      action: 'generate',
      kind: 'service',
      statusCode: 403,
      errorCode: 'AccountOverdueError',
      requestId: 'req-header',
    },
  });
  next.status = 429;
  next.headers = { 'x-request-id': 'sk-private' };
  next.json = { error: { code: url, message: segment.text } };
  await assert.rejects(generate(), { diagnostic: { action: 'generate', kind: 'service', statusCode: 429 } });
  next.status = 200;
  next.json = { error: { code: 'SpeechContentNotSpecifiedByPrompt' } };
  await assert.rejects(generate(), {
    diagnostic: {
      action: 'generate',
      kind: 'service',
      statusCode: 200,
      errorCode: 'SpeechContentNotSpecifiedByPrompt',
    },
  });
  assert.equal(calls.length, 4);
});

test('非 JSON 仍保留状态码，超时和连接中断不伪造方舟错误码', async () => {
  const reply = await requestRecording(segment, async () => ({
    statusCode: 502,
    headers: { 'x-tt-logid': 'trace-12' },
    body: {
      json() {
        throw new SyntaxError(url);
      },
    },
  }));
  assert.deepEqual(reply, {
    status: 502,
    diagnostic: { action: 'generate', kind: 'service', statusCode: 502, requestId: 'trace-12' },
  });
  for (const [name, kind] of [
    ['TimeoutError', 'timeout'],
    ['Error', 'network'],
  ]) {
    const failure = await requestRecording(segment, async () => {
      throw Object.assign(new Error(url), { name });
    });
    assert.deepEqual(failure, { status: 0, diagnostic: { action: 'generate', kind } });
  }
});

test('出场音色、语音凭据或请求范围变化时拒绝派发', async () => {
  const { generate, service, calls } = setup();
  for (const references of [[], ['speaker://missing'], ['file://D:/private'], Array(7).fill('speaker://narrator')])
    await assert.rejects(generate({ references }), { message: 'VOICE_CHANGED' });
  await assert.rejects(generate({ text: '一'.repeat(10001) }), { message: 'VOICE_CHANGED' });
  service.voiceScope = () => 'new-account';
  await assert.rejects(generate(), { message: 'VOICE_CHANGED' });
  service.recordingConnection = async () => {
    throw new Error('敏感配置');
  };
  await assert.rejects(generate(), { message: 'RECORDING_CONFIG' });
  assert.equal(calls.length, 0);
});

test('上游故障、回执不全、密文落库前加密失败、派发后中断均需先核账', async () => {
  const { generate, calls, next, codec } = setup();
  next.status = 403;
  await assert.rejects(generate(), { message: 'RECORDING_AUTH' });
  next.status = 504;
  await assert.rejects(generate(), { message: 'RECEIPT_UNKNOWN' });
  next.status = 200;
  for (const json of [{ ...response, usage: undefined }, { ...response, error: { message: '敏感详情' } }, {}]) {
    next.json = json;
    await assert.rejects(generate(), { message: 'RECEIPT_UNKNOWN' });
  }
  next.json = response;
  codec.encrypt = async () => {
    throw new Error(url);
  };
  await assert.rejects(generate(), { message: 'RECEIPT_UNKNOWN' });
  next.abort = true;
  await assert.rejects(generate(), { message: 'RECEIPT_UNKNOWN' });
  assert.equal(calls.length, 7);
});

test('回执限定凭据和时效，拒绝任意地址、跳转及伪装成音频的页面', async () => {
  const { generate, download, secrets, next, calls } = setup();
  const { receipt } = await generate();
  const saved = JSON.parse(secrets.get(receipt));
  const change = (patch) => secrets.set(receipt, JSON.stringify({ ...saved, ...patch }));
  change({ scope: 'other' });
  await assert.rejects(download(receipt), { message: 'VOICE_CHANGED' });
  change({ expiresAt: Date.now() - 1 });
  await assert.rejects(download(receipt), { message: 'RECORDING_EXPIRED' });
  for (const url of ['https://127.0.0.1/a', 'https://ark-dev.tos-cn-beijing.volces.com.other.org/a', 'file:///test']) {
    change({ url });
    await assert.rejects(download(receipt), { message: 'RECORDING_DOWNLOAD' });
  }
  assert.equal(calls.length, 1);
  change({});
  next.status = 302;
  await assert.rejects(download(receipt), { message: 'RECORDING_DOWNLOAD' });
  next.status = 200;
  next.wave = Buffer.from('<html>' + 'a'.repeat(60));
  await assert.rejects(download(receipt), { message: 'RECORDING_DOWNLOAD' });
  assert.equal(calls.length, 3);
});

test('方舟字幕地址随回执加密，下载不携带密钥，异常字幕不丢音频', async () => {
  const { next, generate, download, calls } = setup();
  next.subtitle = Buffer.from('1\n00:00:00,100 --> 00:00:01,100\n门开了。');
  const withUrl = (subtitle) => ({
    ...response,
    content: { ...response.content, subtitles: [{ format: 'srt', url: subtitle }] },
  });
  next.json = withUrl(url.replace('test.wav', 'part.srt'));
  const saved = await generate();
  assert.doesNotMatch(JSON.stringify(saved), /part.srt|signature/);
  assert.equal((await download(saved.receipt)).subtitles, next.subtitle.toString());
  assert.equal(calls[2].headers, undefined);
  assert.equal(calls[2].method, 'GET');
  next.json = withUrl('https://example.org/part.srt');
  const second = await download((await generate()).receipt);
  assert.deepEqual(second.audio, next.wave);
  assert.equal(second.subtitles, undefined);
  assert.equal(calls.length, 5);
});
