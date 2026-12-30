import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  cloneStorage,
  invalidBindings,
  openDatabase,
  saveWorkspace,
  seedSamples,
} from '../../dist/infrastructure/database/index.js';
import { CloneService } from '../../dist/modules/voice-clone/service.js';

const profile = { name: '溪流', age: '青年', gender: '女', style: '清亮' };
const scope = 'local-project';
const work = { kind: 'work', title: '山林', cover: 'door' };

const fixture = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sr-cast-'));
  const db = openDatabase(root);
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const { id } = saveWorkspace(db, root, work);
  const save = (command, current, speaker) => saveWorkspace(db, root, { id, ...command }, false, speaker, current);
  return { root, db, id, save };
};

test('选角 · 未选旁白不报失效，演示音色不能参与制作，作品与已归档资料隔离', (t) => {
  const { db, root, id, save } = fixture(t);
  assert.deepEqual(invalidBindings(db, id), []);
  seedSamples(db, [{ id: 'local', source: 'system', ...profile }]);
  const command = { kind: 'narrator', id, voiceId: 'local' };
  assert.throws(() => save(command), /音色不可用/);
  saveWorkspace(db, root, command, true);
  assert.deepEqual(invalidBindings(db, id), [{ speaker: '@narrator', voiceId: 'local' }]);
  assert.deepEqual(invalidBindings(db, saveWorkspace(db, root, work).id), []);
  save({ kind: 'archive' });
  assert.deepEqual(invalidBindings(db, id), []);
});

test('选角 · 系统音色无需克隆凭据，锁定的旧版本失效不能借其他版本通过', (t) => {
  const { db, id, save } = fixture(t);
  const speaker = { ...profile, id: 'ark:voice-a' };
  const character = { name: '小林', role: 'lead', description: '', voiceId: speaker.id };
  const { characterId } = save({ kind: 'character', character }, undefined, speaker);
  assert.deepEqual(invalidBindings(db, id), []);
  db.exec(`UPDATE voice_versions SET revoked_at=1;
    INSERT INTO voice_versions(id,voice_id,origin,revision,provider,scope_key,model,speaker_id,state,created_at)
    SELECT 'second',voice_id,origin,2,provider,scope_key,model,speaker_id,state,created_at FROM voice_versions`);
  save({ kind: 'narrator', voiceId: speaker.id }, undefined, speaker);
  assert.deepEqual(invalidBindings(db, id), [{ speaker: characterId, voiceId: speaker.id }]);
  assert.throws(
    () => save({ kind: 'character', character: { ...character, id: characterId } }, scope, speaker),
    /音色不可用/
  );
  db.exec('UPDATE characters SET archived_at=1');
  assert.deepEqual(invalidBindings(db, id), []);
});

const savedClone = (t) => {
  const { db, root, id, save } = fixture(t);
  const voiceId = 'clone:' + randomUUID();
  const record = {
    id: voiceId,
    scope,
    profile,
    stage: 'saved',
    consentAt: Date.now(),
    fileId: 'private-voice-file',
    filename: 'source.wav',
    line: '今天下雨了。',
    attempts: [],
  };
  const audio = (byte) => ({ bytes: new Uint8Array([byte]).buffer, type: 'audio/wav' });
  const storage = (cmd) => cloneStorage(db, root, cmd);
  storage({ op: 'write', record, source: audio(1), sample: audio(2) });
  const available = async (current) => {
    const service = new CloneService({ clone: storage }, { voiceScope: () => current }, {}, () =>
      assert.fail('不得联网')
    );
    const { items } = await service.run({ action: 'list' });
    return items[0].available;
  };
  const narrator = { kind: 'narrator', voiceId };
  const character = { name: '小林', role: 'lead', description: '', voiceId };
  const { characterId } = save({ kind: 'character', character }, scope);
  save(narrator, scope);
  const check = async (current) => {
    assert.equal(await available(current), false);
    assert.deepEqual(invalidBindings(db, id, current), [
      { speaker: '@narrator', voiceId },
      { speaker: characterId, voiceId },
    ]);
    assert.throws(() => save(narrator, current), /克隆音色/);
    assert.throws(() => save({ kind: 'character', character: { ...character, id: characterId } }, current), /克隆音色/);
  };
  return { db, id, storage, record, check, available, save };
};

test('台词校对 · 更换凭据后不能确认旧克隆音色，恢复凭据后可继续', (t) => {
  const { db, save } = savedClone(t);
  const {
    episodeIds: [episodeId],
  } = save({ ...work, episode: { title: '开篇', script: '下雨了。' } });
  db.prepare('UPDATE episodes SET preparation_json=? WHERE id=?').run(
    JSON.stringify({ lines: [{ start: 0, end: 4, speaker: '@narrator' }] }),
    episodeId
  );
  const base = { kind: 'review', episodeId, scriptRev: 0, sourceRev: 1 };
  save({ ...base, reviewRev: 0, edit: { action: 'open' } });
  const confirm = { ...base, reviewRev: 1, edit: { action: 'confirm' } };
  assert.throws(() => save(confirm, 'other-project'), /音色/);
  assert.throws(() => save(confirm), /音色/);
  assert.equal(save(confirm, scope).review.stage, 'produce');
});

test('选角 · 克隆列表、保存与既有角色均核对当前凭据', async (t) => {
  const { db, id, check, available } = savedClone(t);
  assert.equal(await available(scope), true);
  assert.deepEqual(invalidBindings(db, id, scope), []);
  await check(undefined);
  await check('another-project');
});

for (const [reason, sql] of Object.entries({
  已归档: 'UPDATE voices SET archived_at=1',
  过期: 'UPDATE voice_versions SET expires_at=1',
  已撤销: 'UPDATE voice_versions SET revoked_at=1',
  未验收: 'UPDATE voice_versions SET accepted_at=NULL',
  授权范围不匹配: "UPDATE voice_versions SET consent_scope='unknown'",
  文件编号不匹配: "UPDATE voice_versions SET file_id='other-file'",
  凭据不匹配: "UPDATE voice_versions SET scope_key='other-project'",
  缺失试听记录: 'UPDATE voice_clones SET sample_id=NULL',
  仍在试听: "UPDATE voice_clones SET journal=json_set(journal,'$.stage','trial')",
})) {
  test('选角 · 克隆音色不可用 · ' + reason, async (t) => {
    const { db, check } = savedClone(t);
    db.exec(sql);
    await check(scope);
  });
}

test('选角 · 编辑资料不能复活失效的克隆版本', async (t) => {
  const { db, storage, record, check } = savedClone(t);
  db.exec("UPDATE voice_versions SET state='failed'");
  storage({ op: 'write', record: { ...record, profile: { ...profile, name: '新名字' } } });
  await check(scope);
});
