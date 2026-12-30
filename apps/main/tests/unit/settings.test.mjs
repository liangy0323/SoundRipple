import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import undici from 'undici';

import { SettingsService } from '../../dist/modules/settings/service.js';
import { VoiceMedia } from '../../dist/modules/settings/voice-media.js';
import { WorkspaceManager } from '../../dist/modules/workspace/manager.js';
import { createConnectionCheck } from '../../dist/modules/settings/probe.js';
import { inspectLocal, clearCache } from '../../dist/modules/settings/maintenance.js';

const direct = { proxyMode: 'direct', customProxyUrl: '' };
const add = {
  type: 'addModel',
  label: '本机测试',
  provider: 'deepseek',
  fields: { ...direct, model: 'deepseek-flash', baseUrl: 'https://example.invalid/v1', apiKey: 'test-chat-only' },
};
const ark = {
  type: 'saveArk',
  draft: {
    ...direct,
    apiKey: 'test-speech-only',
    accessKeys: { accessKeyId: 'catalog-id', secretAccessKey: 'test-catalog-only' },
  },
};
const setup = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sr-settings-'));
  const db = new DatabaseSync(':memory:');
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  // 测试替身把密文映射保留在进程内，用于断言存储和返回值都没有明文。
  const secrets = new Map();
  const codec = {
    async encrypt(value) {
      const token = Buffer.from(String(secrets.size + 1));
      secrets.set(token.toString(), value);
      return token;
    },
    async decrypt(token) {
      return secrets.get(token.toString());
    },
  };
  const service = new SettingsService(db, codec, root);
  return { root, db, codec, service };
};

test('设置 · 首个模型自动启用、切换、换型清档与移除回退', async (t) => {
  const { db, service, codec, root } = setup(t);
  assert.equal(service.read().activeModelId, null);
  const { activeModelId: id } = await service.apply(add);
  assert.ok(id);
  await service.apply({ type: 'setEffort', id, model: add.fields.model, effort: 'high' });
  await service.apply({ type: 'activateModel', id: 'kimi' });
  await service.apply({ type: 'activateModel', id });
  assert.equal((await service.chatConnection()).effort, 'high');
  await service.apply({ type: 'updateModel', id, fields: { model: 'custom-id' } });
  const restored = new SettingsService(db, codec, root);
  assert.equal((await restored.chatConnection()).effort, null);
  assert.equal((await restored.chatConnection()).apiKey, add.fields.apiKey);
  await assert.rejects(service.apply({ type: 'removeModel', id: 'kimi' }), /预设/);
  assert.equal((await service.apply({ type: 'removeModel', id })).activeModelId, 'kimi');
  assert.equal(db.prepare('SELECT count(*) n FROM settings_secrets').get().n, 0);
});

test('编导 · 用户确认的发送目标必须仍是当前模型，切换密钥或推理档位后已排队的授权失效', async (t) => {
  const { service } = setup(t);
  assert.throws(() => service.directorScope());
  const { activeModelId: id } = await service.apply(add);
  const { baseUrl, model } = add.fields;
  const selected = { modelId: id, baseUrl, model };
  const scope = service.directorScope(selected);
  assert.match(scope, /^[a-f0-9]{64}$/);
  assert.throws(() => service.directorScope({ ...selected, baseUrl: 'https://other.invalid' }));
  assert.throws(() => service.directorScope({ ...selected, model: 'other' }));
  await service.apply(ark);
  assert.equal(service.directorScope(), scope);
  await service.apply({ type: 'setEffort', id, model, effort: 'high' });
  const high = service.directorScope();
  assert.notEqual(high, scope);
  await service.apply({ type: 'updateModel', id, fields: { apiKey: 'another-key' } });
  assert.notEqual(service.directorScope(), high);
  await service.apply({ type: 'activateModel', id: 'kimi' });
  assert.throws(() => service.directorScope(selected));
});

test('设置 · 地址变更不能带走旧密钥，错误不泄密，替换失败回滚并允许清除', async (t) => {
  const { db, service, codec } = setup(t);
  const { activeModelId: id } = await service.apply(add);
  const update = (fields) => service.apply({ type: 'updateModel', id, fields });
  await assert.rejects(update({ baseUrl: 'https://changed.invalid' }), /重新填写/);
  await assert.rejects(update({ baseUrl: 'https://person:pass@example.invalid' }), /有效/);
  await assert.rejects(update({ model: 'a', other: 'unknown' }), /格式/);
  await assert.rejects(update({ apiKey: 'new-value', proxyMode: 'custom', customProxyUrl: 'bad' }), /代理/);
  assert.equal((await service.chatConnection()).apiKey, add.fields.apiKey);
  await update({ apiKey: 'new-value' });
  codec.encrypt = async (key) => {
    throw Error(key);
  };
  await assert.rejects(
    update({ apiKey: 'private-text' }),
    (e) => e.message.includes('系统安全存储') && !e.message.includes('private-text')
  );
  assert.equal((await service.chatConnection()).apiKey, 'new-value');
  assert.equal(db.prepare('SELECT count(*) n FROM settings_secrets').get().n, 1);
  await update({ apiKey: '' });
  await assert.rejects(service.chatConnection(), /API Key/);
});

test('设置 · 三套凭据隔离，配音修改代理保留授权范围，换密钥更新范围，删除保留聊天', async (t) => {
  const { db, service } = setup(t);
  await service.apply(add);
  const saved = await service.apply(ark);
  assert.doesNotMatch(JSON.stringify(saved), /test-.*-only|catalog-id|ciphertext|secret_ref/);
  assert.equal(db.prepare('SELECT count(*) n FROM settings_secrets').get().n, 3);
  const first = await service.recordingConnection();
  assert.equal(first.apiKey, ark.draft.apiKey);
  await service.apply({ type: 'saveArk', draft: { ...direct, proxyMode: 'global' } });
  assert.equal((await service.recordingConnection()).accountScope, first.accountScope);
  await service.apply({ type: 'saveArk', draft: { ...direct, apiKey: 'replaced' } });
  assert.notEqual((await service.recordingConnection()).accountScope, first.accountScope);
  assert.equal((await service.preflightSpeech()).ok, false);
  await service.apply({ type: 'removeArk' });
  assert.equal(db.prepare('SELECT count(*) n FROM settings_secrets').get().n, 1);
  assert.equal((await service.chatConnection()).apiKey, add.fields.apiKey);
});

test('设置 · 连通检测只请求已存模型目录，拒绝任意参数和错误正文回传', async (t) => {
  const { service } = setup(t);
  const { activeModelId: id } = await service.apply(add);
  let statusCode = 200;
  const mock = t.mock.method(undici, 'request', async () => ({
    statusCode,
    body: [Buffer.from(JSON.stringify({ data: [{ id: add.fields.model }], error: 'private-body' }))],
  }));
  const testModel = createConnectionCheck(service);
  assert.equal((await testModel({ type: 'model', id, url: 'https://other.invalid' })).ok, false);
  assert.equal(mock.mock.callCount(), 0);
  assert.equal((await testModel({ type: 'model', id })).ok, true);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, add.fields.baseUrl + '/models');
  assert.equal(options.method, 'GET');
  assert.equal(options.body, undefined);
  statusCode = 401;
  const result = await testModel({ type: 'model', id });
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.message, /private-body/);
});

test('设置 · 火山目录全量成功后才替换，缓存清理仅删除已登记且复核过的文件', async (t) => {
  const { root, service, db } = setup(t);
  await service.apply(ark);
  let total = 1;
  const mock = t.mock.method(undici, 'request', async () => ({
    statusCode: 200,
    body: {
      json: async () => ({
        Result: {
          Total: total,
          Speakers: [
            {
              VoiceType: 'demo',
              Name: '测试音色',
              Description: '轻松旁白',
              Age: '青年',
              Gender: '女',
              TrialURL: 'https://portal.volccdn.com/sample.wav',
              Avatar: 'https://example.invalid/unknown.png',
            },
          ],
        },
      }),
    },
  }));
  const sync = () => service.apply({ type: 'syncArkSpeakers' });
  const { ark: state } = await sync();
  assert.equal(state.sampleCount, 1);
  assert.equal(state.avatarCount, 0);
  assert.deepEqual(service.speakers(), {
    needsProfile: false,
    voices: [
      {
        id: 'ark:demo',
        source: 'system',
        name: '测试音色',
        age: '青年',
        gender: '女',
        style: '轻松旁白',
        hasAvatar: false,
        hasSample: true,
      },
    ],
  });
  assert.equal((await service.preflightSpeech()).ok, true);
  assert.match(mock.mock.calls[0].arguments[0], /ListSpeakers/);
  total = 2;
  await assert.rejects(sync(), /不完整/);
  assert.equal(service.speakers().voices[0].name, '测试音色');
  assert.equal(service.read().ark.sampleCount, 1);
  const dir = join(root, 'cache', 'soundripple');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'preview-' + createHash('sha256').update('ark:demo').digest('hex') + '.wav');
  writeFileSync(file, 'preview');
  writeFileSync(join(dir, 'recording.wav'), 'keep');
  const before = await inspectLocal(db);
  writeFileSync(file, 'changed preview');
  await assert.rejects(clearCache(db, before.cacheRevision), /变化/);
  const after = await inspectLocal(db);
  assert.equal(await clearCache(db, after.cacheRevision), after.cacheBytes);
  assert.ok(existsSync(join(dir, 'recording.wav')));
  assert.equal(existsSync(file), false);
});

test('设置 · 普通偏好不能切换工作目录，导出偏好和代理按顺序保存', async (t) => {
  const { service, root } = setup(t);
  await assert.rejects(service.apply({ type: 'preferences', patch: { workRoot: join(root, 'outside') } }), /格式/);
  await assert.rejects(service.apply({ type: 'preferences', patch: { workRoot: '' } }), /格式/);
  await Promise.all([
    service.apply({ type: 'preferences', patch: { exportFormat: 'flac', loudnessTarget: null, withLrc: false } }),
    service.apply({ type: 'globalProxy', url: 'http://127.0.0.1:7890/' }),
  ]);
  const saved = service.read();
  assert.equal(saved.workRoot, root);
  assert.equal(saved.exportFormat, 'flac');
  assert.equal(saved.withLrc, false);
  assert.equal(saved.loudnessTarget, null);
  assert.equal(saved.globalProxyUrl, 'http://127.0.0.1:7890');
});

test('设置 · 补齐旧库启动偏好，保留模型与密钥', async (t) => {
  const { db, service, codec, root } = setup(t);
  const { activeModelId } = await service.apply(add);
  db.exec('ALTER TABLE preferences DROP COLUMN skip_startup_check');
  const upgraded = new SettingsService(db, codec, root);
  assert.equal(upgraded.read().skipStartupCheck, false);
  await upgraded.apply({ type: 'preferences', patch: { skipStartupCheck: true } });
  const reopened = new SettingsService(db, codec, root);
  assert.equal(reopened.read().skipStartupCheck, true);
  assert.equal(reopened.read().activeModelId, activeModelId);
  assert.equal((await reopened.chatConnection()).apiKey, add.fields.apiKey);
});

test('设置 · 同步音色时仍可编辑模型，移除方舟后丢弃在途结果', { timeout: 3000 }, async (t) => {
  const { service } = setup(t);
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  t.mock.method(undici, 'request', async (_url, { signal }) => {
    started.resolve(signal);
    await finish.promise;
    return {
      statusCode: 200,
      body: {
        json: async () => ({
          Result: { Total: 1, Speakers: [{ VoiceType: 'demo', TrialURL: 'https://portal.volccdn.com/sample.wav' }] },
        }),
      },
    };
  });
  await service.apply(ark);
  const syncing = service.apply({ type: 'syncArkSpeakers' });
  const signal = await started.promise;
  await assert.rejects(service.apply({ type: 'syncArkSpeakers' }), /正在同步/);
  await service.apply(add);
  assert.equal((await service.chatConnection()).apiKey, add.fields.apiKey);
  await service.apply({ type: 'removeArk' });
  assert.equal(signal.aborted, true);
  finish.resolve();
  await assert.rejects(syncing, /变化/);
  assert.equal(service.read().ark.catalogCount, 0);
});

test('设置 · HTTP 接口仅允许本机直连读取模型密钥', async (t) => {
  const { service } = setup(t);
  const { activeModelId: id } = await service.apply({
    ...add,
    fields: { ...add.fields, baseUrl: 'http://example.invalid' },
  });
  await assert.rejects(service.chatConnection(), /HTTPS/);
  await service.apply({
    type: 'updateModel',
    id,
    fields: { baseUrl: 'http://127.0.0.1:8000/v1', apiKey: add.fields.apiKey },
  });
  assert.equal((await service.chatConnection()).apiKey, add.fields.apiKey);
  await service.apply({ type: 'updateModel', id, fields: { proxyMode: 'global' } });
  await assert.rejects(service.chatConnection(), /直连/);
});

test('音色 · 旧目录保留试听并标记待补全，媒体只按目录 ID 读取且不发送凭据', async (t) => {
  const { db, root, service, codec } = setup(t);
  await service.apply(ark);
  db.exec('ALTER TABLE ark_speaker_samples DROP COLUMN profile');
  db.prepare('INSERT INTO ark_speaker_samples(voice_id,sample_url) VALUES(?,?)').run(
    'ark:demo',
    'https://portal.volccdn.com/demo.mp3'
  );
  const reopened = new SettingsService(db, codec, root);
  assert.equal(reopened.speakers().needsProfile, true);
  assert.equal(reopened.speakers().voices[0].name, 'demo');
  const workspace = new WorkspaceManager(
    () => reopened,
    join(root, 'legacy'),
    false,
    () => {}
  );
  const media = new VoiceMedia(db, reopened, workspace);
  const mock = t.mock.method(undici, 'request', async (url, options) => {
    assert.equal(options.headers, undefined);
    assert.equal(url, 'https://portal.volccdn.com/demo.mp3');
    return { statusCode: 200, body: { arrayBuffer: async () => new TextEncoder().encode('ID3test').buffer } };
  });
  await assert.rejects(media.read('https://example.com', 'sample'));
  await assert.rejects(media.read('ark:demo', 'avatar'));
  const [a, b] = await Promise.all([media.read('ark:demo', 'sample'), media.read('ark:demo', 'sample')]);
  assert.deepEqual(a, b);
  assert.equal(a.type, 'audio/mpeg');
  assert.deepEqual(await media.read('ark:demo', 'sample'), a);
  assert.equal(mock.mock.calls.length, 1);
  const cache = await inspectLocal(db);
  assert.equal(cache.cacheBytes, 7);
  await clearCache(db, cache.cacheRevision);
  const avatar =
    'https://lf3-static.bytednsdoc.com/obj/eden-cn/lm_hz_ihsph/ljhwZthlaukjlkulzlp/portal/bigtts/avatar/demo.png';
  db.prepare('UPDATE ark_speaker_samples SET avatar_url=?').run(avatar);
  mock.mock.mockImplementation(async () => ({
    statusCode: 200,
    body: { arrayBuffer: async () => Uint8Array.from(Buffer.from('89504e470d0a1a0a', 'hex')).buffer },
  }));
  assert.equal((await media.read('ark:demo', 'avatar')).type, 'image/png');
  await media.read('ark:demo', 'avatar');
  assert.equal(mock.mock.calls.length, 2);
  await service.apply({ type: 'removeArk' });
  await assert.rejects(media.read('ark:demo', 'avatar'));
  await assert.rejects(media.read('ark:demo', 'sample'));
});

test('音色 · 正式工作区只允许目录内的角色与旁白绑定，多部作品复用同一版本', async (t) => {
  const { db, root, service } = setup(t);
  const workspace = new WorkspaceManager(
    () => service,
    join(root, 'legacy'),
    false,
    () => {}
  );
  const folder = join(root, 'work');
  try {
    await workspace.move(
      folder,
      false,
      async () => true,
      () => {}
    );
    const voiceId = 'ark:speaker_one';
    db.prepare('INSERT INTO ark_speaker_samples(voice_id,profile) VALUES(?,?)').run(
      voiceId,
      JSON.stringify({ name: '角色一', gender: '男' })
    );
    const save = (command) => workspace.request('save', command);
    for (const title of ['甲', '乙']) {
      const { id } = await save({ kind: 'work', title, cover: 'door' });
      await assert.rejects(save({ kind: 'narrator', id, voiceId: 'ark:unknown' }));
      await save({ kind: 'narrator', id, voiceId });
      await save({ kind: 'character', id, character: { name: '主角', role: 'lead', description: '', voiceId } });
    }
    const snap = await workspace.request('load');
    assert.equal(snap.voices.length, 1);
    assert.equal(snap.voices[0].name, '角色一');
    assert.ok(snap.dramas.every((d) => d.narratorVoiceId === voiceId && d.characters[0].voiceId === voiceId));
    const check = new DatabaseSync(join(folder, 'workspace', 'soundripple.sqlite'), { readOnly: true });
    try {
      const records = check.prepare('SELECT state,speaker_id FROM voice_versions').all();
      assert.equal(records.length, 1);
      assert.equal(records[0].state, 'ready');
      assert.equal(records[0].speaker_id, 'speaker_one');
    } finally {
      check.close();
    }
  } finally {
    await workspace.close();
  }
});
