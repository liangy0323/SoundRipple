import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { SettingsService } from '../../dist/modules/settings/service.js';
import { WorkspaceManager } from '../../dist/modules/workspace/manager.js';
import { CloneService } from '../../dist/modules/voice-clone/service.js';

const audio = (value) => ({
  type: 'audio/wav',
  bytes: new TextEncoder().encode('RIFF0000WAVE' + value.repeat(64)).buffer,
});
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
