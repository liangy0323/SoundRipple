// 正好一圈 60 根短线。起点藏进圆形头像边缘，终点保留圆头所需的空间。
const rays = Array.from({ length: 60 }, (_, index) => {
  const angle = (index * Math.PI) / 30;
  const x = Math.sin(angle);
  const y = -Math.cos(angle);
  return { x, y, start: 'M' + (20 * x).toFixed(2) + ' ' + (20 * y).toFixed(2) + 'L' };
});

/**
 * 整圈共用一条路径。静止时保留小幅起伏，真实音频按频带驱动，无声示例使用合成节奏。
 */
export const voiceWavePath = (time = 0, spectrum?: Uint8Array): string => {
  let path = '';
  for (const [i, ray] of rays.entries()) {
    const phase = (i * Math.PI) / 30;
    const ridge = Math.sin(phase * 7 + time * 5) + 0.6 * Math.cos(phase * 11 - time * 8);
    const energy = spectrum ? spectrum[2 + ((i * 7) % 48)] / 255 : Math.sin(time * 6 + phase * 3) ** 2;
    const radius = time === 0 ? 24.4 + 1.45 * ridge : 23.6 + 0.95 * ridge + 4 * energy;
    path += ray.start + (ray.x * radius).toFixed(2) + ' ' + (ray.y * radius).toFixed(2);
  }
  return path;
};

export const idleVoiceWave = voiceWavePath();
