/** 二分定位最后一个已开始的句子，前奏和未开始状态不提前高亮。 */
export const playbackLine = (starts: readonly number[] | undefined, ms: number): number => {
  if (!starts || !Number.isFinite(ms)) return -1;
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (starts[mid] <= ms) low = mid + 1;
    else high = mid;
  }
  return low - 1;
};
