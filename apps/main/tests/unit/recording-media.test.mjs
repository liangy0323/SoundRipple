import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { schema } from '../../dist/infrastructure/database/schema.js';
import { playbackResponse } from '../../dist/infrastructure/playback/response.js';
import {
  mergeRecordings,
  recoverRecording,
  stageRecording,
  validRecording,
} from '../../dist/infrastructure/audio/index.js';

const setup = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'soundripple-wave-'));
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const asset = (id) => join(root, 'assets', id);
  const add = (raw) => stageRecording(root, raw).publish(db);
  return { root, db, asset, add };
};

// 历史录音的采样帧前有 LIST，末尾另有 C2PA。两者都不能作为声音拼接到下一段。
const wave = (value, frames = 4800, rate = 48000) => {
  const pcm = Buffer.alloc(frames * 4, value);
  const header = Buffer.alloc(56);
  const trailer = Buffer.alloc(12, 0xff);
  trailer.write('C2PA');
  trailer.writeUInt32LE(4, 4);
  header.write('RIFF');
  header.writeUInt32LE(header.length + pcm.length + trailer.length - 8, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('LIST', 36);
  header.writeUInt32LE(3, 40);
  header.write('abc', 44);
  header.write('data', 48);
  header.writeUInt32LE(pcm.length, 52);
  return Buffer.concat([header, pcm, trailer]);
};

test('整集按剧本顺序拼接 PCM，保留重复台词及末帧，时长按全部采样帧计算', async (t) => {
  const { root, db, asset, add } = setup(t);
  const a = wave(1, 4820);
  const b = wave(2, 9600);
  const first = add(a);
  const second = add(b);
  assert.equal(add(a), first);
  const result = await mergeRecordings(db, root, [first, second, first], new AbortController().signal);
  assert.equal(result.durationMs, 401);
  assert.equal(db.prepare('SELECT count(*) AS n FROM assets').get().n, 2);
  const master = result.publish(db);
  assert.equal(validRecording(db, root, master), true);
  const bytes = readFileSync(asset(master));
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
  assert.deepEqual(readFileSync(asset(first)), a);
  assert.deepEqual(bytes.subarray(44), Buffer.concat([a, b, a].map((part) => part.subarray(56, -12))));
});

test('损坏、错码、截断和不完整采样帧不得作为录音，文件被替换后失效，原回执重下可修复', (t) => {
  const { root, db, asset, add } = setup(t);
  const valid = wave(9);
  const bad = (offset, value) => {
    const raw = Buffer.from(valid);
    raw.writeUInt32LE(value, offset);
    return raw;
  };
  for (const bytes of [valid.subarray(0, -4), bad(20, 3), bad(4, 8), bad(28, 1), bad(52, 19199), bad(52, 0)])
    assert.throws(() => add(bytes), /RECORDING_MEDIA/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM assets').get().n, 0);
  const id = add(valid);
  assert.equal(validRecording(db, root, id), true);
  writeFileSync(asset(id), wave(7));
  assert.equal(validRecording(db, root, id), false);
  assert.equal(add(valid), id);
  assert.equal(validRecording(db, root, id), true);
  rmSync(asset(id));
  assert.equal(validRecording(db, root, id), false);
});

test('落盘后登记前中断，按原尝试的摘要和长度恢复，拒绝未知文件与迟到发布', (t) => {
  const { root, db, asset } = setup(t);
  const source = wave(5);
  const digest = createHash('sha256').update(source).digest('hex');
  stageRecording(root, source);
  assert.equal(validRecording(db, root, digest), false);
  assert.throws(() => recoverRecording(root, digest, source.length + 1));
  assert.throws(() => recoverRecording(root, '../' + digest, source.length));
  const stale = recoverRecording(root, digest, source.length);
  writeFileSync(asset(digest), wave(4));
  assert.throws(() => stale.publish(db));
  assert.throws(() => recoverRecording(root, digest, source.length));
  assert.equal(db.prepare('SELECT count(*) AS n FROM assets').get().n, 0);
  writeFileSync(asset(digest), source);
  const recovered = recoverRecording(root, digest, source.length);
  assert.equal(recovered.durationMs, 100);
  assert.equal(recovered.publish(db), digest);
  assert.equal(validRecording(db, root, digest), true);
});

test('缺段、参数不匹配或取消合成时不发布、不保留半成品', async (t) => {
  const { root, db, add } = setup(t);
  const first = add(wave(1));
  const second = add(wave(2, 4410, 44100));
  const controller = new AbortController();
  for (const ids of [[], [first, 'unknown'], [first, second]])
    await assert.rejects(mergeRecordings(db, root, ids, controller.signal), /RECORDING_MEDIA/);
  const pending = mergeRecordings(db, root, [first, first], controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(readdirSync(join(root, 'staging')), []);
  assert.equal(readdirSync(join(root, 'assets')).length, 2);
  assert.equal(validRecording(db, root, first), true);
});

test('成片协议只查 UUID，支持首段、末段与拖动，拒绝越界、多段和原始路径', async (t) => {
  const { asset, add } = setup(t);
  const audio = wave(3);
  const path = asset(add(audio));
  const id = randomUUID();
  const url = 'soundripple://master/' + id;
  let lookups = 0;
  const locate = async (key) => {
    lookups++;
    if (key !== id) throw new Error(path);
    return { path, size: statSync(path).size };
  };
  const read = (range) => playbackResponse(new Request(url, { headers: range ? { range } : {} }), locate);
  for (const address of [url + '?path=private', 'soundripple://other/' + id, 'soundripple://master/file.wav'])
    assert.equal((await playbackResponse(new Request(address), locate)).status, 404);
  assert.equal(lookups, 0);
  for (const [range, start, end] of [
    [null, 0, audio.length],
    ['bytes=0-43', 0, 44],
    ['bytes=151-', 151, audio.length],
    ['bytes=-30', audio.length - 30, audio.length],
    ['bytes=100-99999999', 100, audio.length],
  ]) {
    const res = await read(range);
    assert.equal(res.status, range ? 206 : 200);
    assert.equal(res.headers.get('content-length'), String(end - start));
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), audio.subarray(start, end));
  }
  for (const range of ['bytes=9-1', 'bytes=0-1,4-8', 'bytes=-0', 'bytes=' + audio.length + '-']) {
    const res = await read(range);
    assert.equal(res.status, 416);
    assert.equal(res.headers.get('content-range'), 'bytes */' + audio.length);
  }
  rmSync(path);
  const missing = await read(null);
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), '');
});
