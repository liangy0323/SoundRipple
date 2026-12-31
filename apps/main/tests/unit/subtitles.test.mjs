import assert from 'node:assert/strict';
import test from 'node:test';
import { alignSegment, formatLrc } from '../../dist/infrastructure/audio/subtitles.js';

test('按顺序对齐连续短句、同句多条字幕、重复词和字幕角色前缀', () => {
  const srt =
    '\uFEFF1\r\n00:00:00,120 --> 00:00:00,400\r\n旁白：门\r\n\r\n2\r\n00:00:00,500 --> 00:00:01,000\r\n开了。\r\n\r\n3\r\n00:00:01,350 --> 00:00:02,000\r\n是谁？\r\n\r\n4\r\n00:00:02,500 --> 00:00:03,000\r\n是谁？';
  assert.deepEqual(alignSegment(['门开了！', '是谁？', '是谁？'], 3200, srt), {
    startsMs: [120, 1350, 2500],
    estimated: false,
  });
});
test('合并字幕在有效范围内插值，损坏或缺失字幕按长度估算', () => {
  assert.deepEqual(alignSegment(['走', '快走吧'], 4000, '1\n00:00:00,200 --> 00:00:02,200\n走！快走吧！'), {
    startsMs: [200, 700],
    estimated: true,
  });
  assert.deepEqual(alignSegment(['走', '快走吧'], 4000, '字幕不可读'), { startsMs: [0, 1000], estimated: true });
  assert.equal(formatLrc(['第一句\r\n接上', '第二句'], [0, 3600999]), '[00:00.00]第一句 接上\r\n[60:00.99]第二句\r\n');
});
