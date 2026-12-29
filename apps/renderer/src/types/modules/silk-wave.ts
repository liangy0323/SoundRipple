/**
 * 丝绸多层波带声纹的运行态：
 * idle 待机轻呼吸，recording 实时跟随人声，simulating 演示模拟人声起伏，silent 静音收平，ready 录制完成缓流
 */
export type SilkWaveMode = 'idle' | 'recording' | 'simulating' | 'silent' | 'ready';

/**
 * 解析后的三通道 RGB 颜色值
 */
export interface RgbColor {
  /**
   * 红色通道（0–255）
   */
  r: number;

  /**
   * 绿色通道（0–255）
   */
  g: number;

  /**
   * 蓝色通道（0–255）
   */
  b: number;
}

/**
 * 单层丝绸声纹波带的几何与配色参数
 */
export interface RibbonLayer {
  /**
   * 主谐波频率系数
   */
  freq1: number;

  /**
   * 次谐波频率系数
   */
  freq2: number;

  /**
   * 主谐波流动速率
   */
  speed1: number;

  /**
   * 次谐波流动速率
   */
  speed2: number;

  /**
   * 主谐波初始相位
   */
  phase1: number;

  /**
   * 次谐波初始相位
   */
  phase2: number;

  /**
   * 振幅缩放比例
   */
  ampScale: number;

  /**
   * 波带厚度系数
   */
  thicknessScale: number;

  /**
   * 绑定的低/中/高频段索引
   */
  bandIndex: 0 | 1 | 2;

  /**
   * 填充透明度基准
   */
  fillAlpha: number;

  /**
   * 高光脊线透明度基准
   */
  ridgeAlpha: number;

  /**
   * 调色板循环偏移
   */
  paletteShift: number;
}
