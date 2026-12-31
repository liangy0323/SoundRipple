import type { LineRange } from './studio-tasks';

/**
 * 只定位已确认的校对版本。正文、音色和录制范围均由工作区重新查出。
 */
export interface ProductionTarget {
  /**
   * 作品标识。
   */
  id: string;
  /**
   * 需要核对的单集。
   */
  episodeId: string;
  /**
   * 当前原稿版本。
   */
  sourceRev: number;
  /**
   * 编导稿版本，旧分句稿为零。
   */
  scriptRev: number;
  /**
   * 最后一次归属确认对应的校对版本。
   */
  reviewRev: number;
}

/**
 * 按原文位置排列的可朗读台词，不含未朗读的标签。
 */
export interface ProductionLine extends Pick<LineRange, 'speaker' | 'kind'> {
  /**
   * 从单集原稿截取的正文，重复台词按出现顺序保留。
   */
  text: string;
}

/**
 * 出场角色的公开选声信息，不包含注册文件编号或授权资料。
 */
export interface ProductionRole {
  /**
   * 剧内角色标识或旁白。
   */
  id: string;
  /**
   * 显示在剧本上的署名。
   */
  name: string;
  /**
   * 本地音色库标识。
   */
  voiceId: string;
  /**
   * 供创作者识别的音色名称。
   */
  voiceName: string;
  /**
   * system 是官方音色，clone 是用户已保存的克隆音色。
   */
  source: 'system' | 'clone';
}

/**
 * 一段连续台词的录制范围。仅供核对，不构成录制许可。
 */
export interface ProductionSegment {
  /**
   * 首句下标，从零起。
   */
  start: number;
  /**
   * 下一段起点，不含本下标。
   */
  end: number;
  /**
   * 角色标识到本段参考声音序号的映射，从一开始。
   */
  slots: Record<string, number>;
  /**
   * 新录、沿用已核验的历史录音，或凭已有回执继续下载。
   */
  action: 'record' | 'reuse' | 'download';
  /**
   * 单句明显偏长，建议核对停顿，不等同于实际输出时长。
   */
  longLine?: true;
}

/**
 * 整集清单仅描述打开窗口当时的状态，关闭后丢弃。
 */
export interface ProductionPlan {
  /**
   * 清单指纹，只用于核对二次确认时的范围，不能单独授权录制。
   */
  token?: string;
  /**
   * 本次将替代的未完成录制。
   */
  taskId?: string;
  /**
   * 旧请求可能已计费，需要先核账再决定是否重录。
   */
  warning?: string;
  /**
   * 完整的校对稿。
   */
  lines: ProductionLine[];
  /**
   * 只包含本集出场的角色和旁白。
   */
  cast: ProductionRole[];
  /**
   * 按剧本顺序覆盖所有台词的区间。
   */
  segments: ProductionSegment[];
  /**
   * 不含视频的参考生成公开单价，单位为元每分钟。
   */
  pricePerMinute: number;
}

/**
 * 返回成片标识、实际时长和逐句时间，文件由主进程管理。
 */
export interface ProductionMaster {
  /**
   * 发布时生成的版本标识。
   */
  id: string;
  /**
   * 按本地音频帧数计算的毫秒数。
   */
  durationMs: number;
  /** 按最终演播稿顺序排列的句首时间，单位为毫秒。 */
  startsMs?: number[];
  /** 有台词未匹配字幕，已按录音段内的文本长度插值。 */
  estimated?: boolean;
}

/**
 * 单句无法编排时返回可定位的提示。库不可读或版本不符时调用失败。
 */
export type ProductionPreview =
  | ProductionPlan
  | {
      /**
       * 问题句在本集中的序号，从一开始。
       */
      line: number;
      /**
       * 不附带正文、文件或平台凭据的修正建议。
       */
      message: string;
    };
