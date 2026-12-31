import { expect, it } from '@rstest/core';
import { playbackLine } from '@/components/business/episode-player/playback-line';
it('按音频位置跟随，支持前奏、跨句、回拖与播放结束', () => {
  const starts = [400, 2200, 3800, 5200];
  expect([0, 400, 2199, 2200, 5500, 3800, 600, -1].map((ms) => playbackLine(starts, ms))).toEqual([
    -1, 0, 0, 1, 3, 2, 0, -1,
  ]);
  expect(playbackLine(undefined, 900)).toBe(-1);
});
