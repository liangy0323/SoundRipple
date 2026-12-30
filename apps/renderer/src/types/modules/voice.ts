import type { CloneSummary } from '@soundripple/shared';
import type { ComputedRef, Ref } from 'vue';
import type { ControlOption } from './controls';

/**
 * 本地试听提供实时频谱，无声示例仅驱动预览动画。
 */
export type VoiceWaveSource = AnalyserNode | 'preview';

/**
 * 系统预设只读，演示音色仅在本次会话中管理。
 */
export interface Voice {
  /**
   * 列表、编辑与试听共用的标识。
   */
  id: string;
  /**
   * 音色所属页签。
   */
  source: 'system' | 'clone';
  /**
   * 音色名称。
   */
  name: string;
  /**
   * 没有头像时，列表和播放器共用默认图标。
   */
  avatar?: string;
  /**
   * 年龄段。
   */
  age: string;
  /**
   * 声线性别。
   */
  gender: string;
  /**
   * 音色特点和适用场景。
   */
  style: string;
  /**
   * 仅导入的原声可在本地回放。
   */
  sample?: File;
  /** 官方目录明确标记是否提供试听，演示音色不使用该字段。 */
  hasSample?: boolean;
  /**
   * 会话内的演示条目，不具备云端身份或制作权限。
   */
  preview?: boolean;
  /** 已持久化的克隆候选和验收状态。 */
  clone?: CloneSummary;
}

/**
 * 音色库的分类、筛选和会话内操作。
 */
export interface VoiceLibraryState {
  /**
   * 当前分类。
   */
  source: Ref<Voice['source']>;
  /**
   * 年龄筛选值。
   */
  age: Ref<string>;
  /**
   * 性别筛选值。
   */
  gender: Ref<string>;
  /**
   * 搜索名称和声音描述。
   */
  keyword: Ref<string>;
  /**
   * 含全部年龄的筛选项。
   */
  ageOptions: ComputedRef<readonly ControlOption[]>;
  /**
   * 含全部性别的筛选项。
   */
  genderOptions: ComputedRef<readonly ControlOption[]>;
  /**
   * 按来源分组的完整数据。
   */
  groups: ComputedRef<Record<Voice['source'], readonly Voice[]>>;
  /**
   * 带数量的分类页签。
   */
  tabs: ComputedRef<readonly { value: Voice['source']; label: string; count: number }[]>;
  /**
   * 当前可见音色。
   */
  rows: ComputedRef<readonly Voice[]>;
  /**
   * 清除当前条件。
   */
  reset: () => void;
  /**
   * 新增或更新演示音色。
   */
  save: (voice: Voice) => void;
}
