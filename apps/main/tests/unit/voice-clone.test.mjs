import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { SettingsService } from '../../dist/modules/settings/service.js';
import { WorkspaceManager } from '../../dist/modules/workspace/manager.js';
import { CloneService } from '../../dist/modules/voice-clone/service.js';

const audio = (value) => {
  const wav = Buffer.alloc(44 + 64, value);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(64, 40);
  return { type: 'audio/wav', bytes: wav.buffer };
};
const register = {
  action: 'register',
  consent: true,
  profile: { name: '角色', age: '青年', gender: '男', style: '干净' },
  sample: audio('A'),
};
const generate = (id) => ({ action: 'generate', id, line: '今天天气怎么样？', confirmed: true });
const accept = (id) => ({ action: 'accept', id, line: generate(id).line, confirmed: true });
const remove = (id) => ({ action: 'remove', id, confirmed: true });

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'sr-clone-'));
  const db = new DatabaseSync(':memory:');
  const codec = { encrypt: async (s) => Buffer.from(s), decrypt: async (b) => Buffer.from(b).toString() };
  const settings = new SettingsService(db, codec, root);
  await settings.apply({ type: 'saveArk', draft: { apiKey: 'fake-test', proxyMode: 'direct', customProxyUrl: '' } });
  const open = () =>
    new WorkspaceManager(
      () => settings,
      join(root, 'legacy'),
      false,
      () => {}
    );
  const workspace = open();
  await workspace.move(
    join(root, 'work'),
    false,
    async () => true,
    () => {}
  );
  const calls = [];
  const responses = {
    register: { fileId: 'file-v-1' },
    find: { fileId: 'file-v-1' },
    check: { fileId: 'file-v-1', state: 'active' },
    generate: { receipt: 'cg-1', durationMs: 3210, url: 'https://example.invalid/test' },
    download: { sample: audio('B') },
    delete: {},
  };
  const make = (w) =>
    new CloneService(w, settings, codec, async (command) => {
      calls.push(command.action);
      return responses[command.action];
    });
  t.after(async () => {
    await workspace.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { service: make(workspace), workspace, settings, responses, calls, open, make };
}

for (const phase of ['generate', 'download', 'unknown']) {
  test('退出 · 生成与下载期间先保存结果，未知请求不重发 · ' + phase, async (t) => {
    const { service, workspace, responses, calls, open, make } = await setup(t);
    const { id } = await service.run(register);
    const pending = Promise.withResolvers();
    const sent = Promise.withResolvers();
    const step = phase === 'download' ? 'download' : 'generate';
    const reply = responses[step];
    Object.defineProperty(responses, step, {
      configurable: true,
      get() {
        sent.resolve();
        return pending.promise;
      },
    });
    const active = service.run(generate(id));
    await sent.promise;
    const closing = workspace.close();
    try {
      assert.equal(workspace.cloneBusy, true);
      assert.equal(workspace.close(), closing);
      await assert.rejects(
        workspace.whileCloning(() => assert.fail('不应派发')),
        /存储操作/
      );
      await assert.rejects(workspace.request('save', {}), /工作目录/);
    } finally {
      pending.resolve(phase === 'unknown' ? { error: '网络中断' } : phase === 'download' ? { error: '未下载' } : reply);
    }
    const result = await active;
    await closing;
    assert.equal(workspace.cloneBusy, false);
    const reopened = open();
    try {
      const [{ record }] = await reopened.clone({ op: 'list' });
      assert.equal(record.stage, phase === 'unknown' ? 'generating' : phase === 'download' ? 'download' : 'trial');
      assert.equal(result.items[0].stage, record.stage);
      assert.equal(record.receipt, phase === 'unknown' ? undefined : 'cg-1');
      assert.equal(record.attempts.length, 1);
      if (phase === 'download') {
        assert.ok(record.download);
        Object.defineProperty(responses, 'download', { value: reply });
        const resumed = await make(reopened).run({ action: 'download', id });
        assert.equal(resumed.items[0].stage, 'trial');
      }
      if (phase !== 'unknown') assert.deepEqual(await make(reopened).media(id, 'sample'), audio('B'));
      assert.equal(calls.filter((call) => call === 'generate').length, 1);
    } finally {
      await reopened.close();
    }
  });
}

test('克隆 · 授权、注册、付费确认与试听验收分开，保存后可跨重启绑定，引用期间禁止删除', async (t) => {
  const { service, workspace, calls, open, make } = await setup(t);
  await assert.rejects(service.run({ ...register, consent: false }));
  const { id, items } = await service.run(register);
  assert.equal(items[0].stage, 'ready');
  assert.deepEqual(calls, ['register', 'check']);
  assert.ok((await service.run(accept(id))).error);
  await assert.rejects(service.run({ ...generate(id), confirmed: false }));
  const trial = await service.run(generate(id));
  assert.equal(trial.items[0].stage, 'trial');
  await assert.rejects(service.run({ ...accept(id), confirmed: false }));
  assert.ok((await service.run({ ...accept(id), line: '别的台词' })).error);
  assert.deepEqual(await service.media(id, 'sample'), audio('B'));
  assert.deepEqual(await service.media(id, 'source'), audio('A'));
  assert.equal((await service.run(accept(id))).items[0].available, true);
  assert.deepEqual(calls, ['register', 'check', 'check', 'generate', 'download']);
  await workspace.close();
  const second = open();
  try {
    const reopened = make(second);
    const list = await reopened.run({ action: 'list' });
    assert.equal(list.items[0].id, id);
    assert.doesNotMatch(JSON.stringify(list), /file-v-|example.invalid|fake-test/);
    const work = await second.request('save', { kind: 'work', title: '示例剧', cover: 'door' });
    await second.request('save', { kind: 'narrator', id: work.id, voiceId: id });
    assert.deepEqual((await reopened.run(remove(id))).items[0].references, ['示例剧 · 旁白']);
    assert.ok(!calls.includes('delete'));
  } finally {
    await second.close();
  }
});

test('克隆 · 重启后直接保存待验收试听，重复保存不连接方舟也不重复建版本', async (t) => {
  const { service, workspace, calls, open, make, settings } = await setup(t);
  const { id } = await service.run(register);
  await service.run(generate(id));
  await workspace.close();
  const second = open();
  try {
    const reopened = make(second);
    const { items } = await reopened.run({ action: 'list' });
    assert.equal(items[0].stage, 'trial');
    assert.deepEqual(await reopened.media(id, 'sample'), audio('B'));
    settings.recordingConnection = async () => {
      throw new Error('离线保存不应请求语音服务');
    };
    for (let i = 0; i < 2; i++) {
      const result = await reopened.run(accept(id));
      assert.equal(result.error, undefined);
      assert.equal(result.items[0].available, true);
    }
    assert.ok((await reopened.run({ ...accept(id), line: '不匹配的台词' })).error);
    assert.deepEqual(calls, ['register', 'check', 'check', 'generate', 'download']);
  } finally {
    await second.close();
  }
});

test('克隆 · 上传回执未知只查询，处理期间禁止试听，下载重试不重复生成，删除失败可恢复', async (t) => {
  const { service, responses, calls } = await setup(t);
  responses.register = { error: '超时' };
  responses.check.state = 'processing';
  const { id } = await service.run(register);
  assert.equal((await service.run({ action: 'check', id })).items[0].stage, 'processing');
  assert.ok((await service.run(generate(id))).error);
  responses.check.state = 'active';
  await service.run({ action: 'check', id });
  responses.download = { error: '下载中断' };
  assert.equal((await service.run(generate(id))).items[0].stage, 'download');
  assert.ok((await service.run(generate(id))).error);
  responses.download = { sample: audio('B') };
  assert.equal((await service.run({ action: 'download', id })).items[0].stage, 'trial');
  assert.equal(calls.filter((a) => a === 'register').length, 1);
  assert.equal(calls.filter((a) => a === 'generate').length, 1);
  await service.run(accept(id));
  responses.delete = { error: '服务暂不可用' };
  assert.equal((await service.run(remove(id))).items[0].stage, 'deleting');
  responses.delete = {};
  assert.deepEqual((await service.run(remove(id))).items, []);
});

test('克隆 · 付费回执丢失不能自动重发，凭据变化阻止跨项目操作', async (t) => {
  const { service, responses, calls, settings } = await setup(t);
  const { id } = await service.run(register);
  responses.generate = { error: '中断' };
  await service.run(generate(id));
  assert.ok((await service.run(generate(id))).error);
  assert.equal(calls.filter((a) => a === 'generate').length, 1);
  await service.run({ action: 'reconcile', id });
  await settings.apply({ type: 'saveArk', draft: { apiKey: 'fake-other', proxyMode: 'direct', customProxyUrl: '' } });
  assert.equal((await service.run({ action: 'list' })).items[0].sameAccount, false);
  assert.ok((await service.run(remove(id))).error);
  assert.ok(!calls.includes('delete'));
});

test('克隆 · 删除一个音色不影响共用的录音和试听，重新采集不复用旧的云端标识', async (t) => {
  const { service, responses } = await setup(t);
  const first = await service.run(register);
  await service.run(generate(first.id));
  await service.run(accept(first.id));
  responses.register.fileId = responses.check.fileId = 'file-v-2';
  const second = await service.run(register);
  await service.run(generate(second.id));
  await service.run(accept(second.id));
  assert.notEqual(first.id, second.id);
  assert.ok((await service.run(remove(first.id))).error);
  responses.check.fileId = 'file-v-1';
  const result = await service.run(remove(first.id));
  assert.equal(result.error, undefined);
  assert.equal(result.items.length, 1);
  assert.deepEqual(await service.media(second.id, 'source'), audio('A'));
  assert.deepEqual(await service.media(second.id, 'sample'), audio('B'));
  responses.check.fileId = 'file-v-2';
  assert.deepEqual((await service.run(remove(second.id))).items, []);
});

test('克隆 · 注册结果未知时必须查完文件列表才可清理本地录音，不删除不确定的远端文件', async (t) => {
  const { service, responses, calls } = await setup(t);
  responses.register = { error: '连接中断' };
  const { id } = await service.run(register);
  assert.ok((await service.run(remove(id))).error);
  responses.find = { error: '列表请求超时' };
  assert.ok((await service.run(remove(id))).error);
  assert.deepEqual(await service.media(id, 'source'), audio('A'));
  responses.find = { missing: true };
  assert.deepEqual((await service.run(remove(id))).items, []);
  assert.deepEqual(calls, ['register', 'find', 'find', 'find']);
});

test('克隆 · 自动查询只恢复原项目的注册，不能跨凭据核对或再次上传', async (t) => {
  const { service, responses, calls, settings } = await setup(t);
  responses.register = { error: '连接中断' };
  const { id } = await service.run(register);
  responses.find = { fileId: responses.check.fileId };
  responses.check.state = 'processing';
  const poll = { action: 'check', id, automatic: true };
  assert.equal((await service.run(poll)).items[0].stage, 'processing');
  await settings.apply({ type: 'saveArk', draft: { apiKey: 'fake-other', proxyMode: 'direct', customProxyUrl: '' } });
  assert.ok((await service.run(poll)).error);
  assert.deepEqual(calls, ['register', 'find', 'check']);
  responses.check.state = 'active';
  assert.equal((await service.run({ action: 'check', id })).items[0].stage, 'ready');
  await service.run(poll);
  assert.deepEqual(calls, ['register', 'find', 'check', 'check']);
});

const nextTrial = { receipt: 'cg-2', durationMs: 4230, url: 'https://example.invalid/second' };

for (const phase of ['拒绝', '回执未知', '下载中断', '音频截断', '写盘失败']) {
  test('克隆 · 重新生成' + phase + '，重启后仍可播放和保存上一条试听', async (t) => {
    const { service, workspace, responses, calls, open, make } = await setup(t);
    const { id } = await service.run(register);
    await service.run(generate(id));
    const line = '明天去海边吧。';
    responses.generate = nextTrial;
    responses.download = { sample: audio('C') };
    if (phase === '拒绝') responses.generate = { rejected: true, error: '429' };
    if (phase === '回执未知') responses.generate = { error: '连接中断' };
    if (phase === '下载中断') responses.download = { error: '下载中断' };
    if (phase === '音频截断') responses.download.sample.bytes = responses.download.sample.bytes.slice(0, -2);
    if (phase === '写盘失败') {
      const clone = workspace.clone.bind(workspace);
      workspace.clone = async (command) => {
        if (command.op === 'write' && command.sample) throw new Error('磁盘空间不足');
        return clone(command);
      };
    }
    const result = await service.run({ ...generate(id), line });
    assert.ok(result.error);
    const stage = phase === '拒绝' ? 'trial' : phase === '回执未知' ? 'generating' : 'download';
    assert.equal(result.items[0].stage, stage);
    assert.equal(result.items[0].line, generate(id).line);
    assert.equal(result.items[0].pendingLine, stage === 'trial' ? undefined : line);
    await workspace.close();
    const second = open();
    try {
      const reopened = make(second);
      const list = await reopened.run({ action: 'list' });
      assert.deepEqual(list.items, result.items);
      assert.doesNotMatch(JSON.stringify(list), /cg-2|example.invalid/);
      const [{ record }] = await second.clone({ op: 'list' });
      assert.equal(record.line, generate(id).line);
      assert.equal(record.receipt, 'cg-1');
      assert.equal(record.durationMs, 3210);
      assert.deepEqual(await reopened.media(id, 'sample'), audio('B'));
      if (stage === 'download') {
        assert.equal(record.pending.receipt, 'cg-2');
        assert.equal(record.pending.durationMs, 4230);
        assert.ok(record.pending.download);
      }
      if (stage !== 'trial') assert.ok((await reopened.run(generate(id))).error);
      assert.ok((await reopened.run({ ...accept(id), line })).error);
      const count = calls.length;
      const saved = await reopened.run(accept(id));
      assert.equal(saved.error, undefined);
      assert.equal(saved.items[0].available, true);
      assert.deepEqual(await reopened.media(id, 'sample'), audio('B'));
      const [{ record: accepted }] = await second.clone({ op: 'list' });
      assert.equal(accepted.receipt, 'cg-1');
      if (stage === 'download') assert.equal(accepted.attempts[1].id, 'cg-2');
      if (stage === 'generating') {
        assert.equal(saved.items[0].pendingLine, line);
        assert.ok((await reopened.run(remove(id))).error);
        const checked = await reopened.run({ action: 'reconcile', id });
        assert.equal(checked.items[0].stage, 'saved');
        assert.equal(checked.items[0].pendingLine, undefined);
      }
      assert.equal(calls.length, count);
      assert.equal(calls.filter((action) => action === 'generate').length, 2);
    } finally {
      await second.close();
    }
  });
}

test('克隆 · 下载重试只用已付费回执，成功后同句旧试听不能误保存新版', async (t) => {
  const { service, workspace, responses, calls, open, make } = await setup(t);
  const { id } = await service.run(register);
  await service.run(generate(id));
  responses.generate = nextTrial;
  responses.download = { error: '下载中断' };
  await service.run(generate(id));
  await workspace.close();
  const second = open();
  try {
    const reopened = make(second);
    responses.download = { sample: audio('C') };
    const count = calls.length;
    const result = await reopened.run({ action: 'download', id });
    const [{ record }] = await second.clone({ op: 'list' });
    assert.equal(record.receipt, 'cg-2');
    assert.equal(record.durationMs, 4230);
    assert.equal(record.pending, undefined);
    assert.deepEqual(await reopened.media(id, 'sample'), audio('C'));
    assert.ok((await reopened.run(accept(id))).error);
    const saved = await reopened.run({ ...accept(id), trialRevision: result.items[0].trialRevision });
    assert.equal(saved.items[0].available, true);
    assert.deepEqual(calls.slice(count), ['download']);
  } finally {
    await second.close();
  }
});
