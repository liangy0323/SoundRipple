import type { ServiceProxy, StudioPreferences } from '@soundripple/shared';
import type { icons } from '@/constants';

export type LucideIconName = keyof typeof icons;
export type SegmentedOption<T extends string> = { value: T; label: string };

/**
 * 导出音频格式：与共享 StudioPreferences['exportFormat'] 完全一致
 */
export type ExportFormat = StudioPreferences['exportFormat'];

/**
 * 响度标准化界面分段选项：-16 播客，-14 视频，raw 保持原始电平（对应共享 null）
 */
export type LoudnessTarget = '-16' | '-14' | 'raw';

/**
 * 设置中心左侧导航分区标识
 */
export type SettingsTabId = 'models' | 'speech' | 'proxy' | 'export' | 'storage' | 'about';

/**
 * 单个模型或语音服务的网络代理策略
 */
export type ProxyMode = ServiceProxy['proxyMode'];

/**
 * 聊天模型唯一标识（预设为服务商名，个人新增为 model-*）
 */
export type LlmProviderId = string;

/**
 * 连通性测试运行状态
 */
export type ConnectionTestStatus = 'idle' | 'testing' | 'ok' | 'error';

/**
 * 设置快照读取状态：idle 初始，loading 读取中，ready 已就绪，error 读取失败
 */
export type SettingsLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * 检查更新运行状态：idle 初始，checking 检查中，current 已是最新，available 有新版本，error 检查失败
 */
export type UpdateCheckStatus = 'idle' | 'checking' | 'current' | 'available' | 'error';

/**
 * 单条模型在前端会话中的连通性检测状态（仅瞬态，不落库）
 */
export interface ModelConnectionState {
  /**
   * 最近一次连通测试状态
   */
  status: ConnectionTestStatus;

  /**
   * 最近一次连通测试反馈文案
   */
  message: string;
}

/**
 * 新增聊天模型时的表单提交载荷
 */
export interface AddLlmModelInput {
  /**
   * 显示名称（可为空，为空时主进程沿用模型 ID）
   */
  label: string;

  /**
   * 模型 ID
   */
  model: string;

  /**
   * 接口基础地址
   */
  baseUrl: string;

  /**
   * 临时输入的密钥（可选；绝不持久化到 Web 存储）
   */
  apiKey: string;

  /**
   * 代理策略
   */
  proxyMode: ProxyMode;

  /**
   * 独立代理地址
   */
  customProxyUrl: string;
}

/**
 * 模型编辑区本地草稿状态（隔离未提交输入与主进程真实快照，密钥仅短期留存并在提交/取消后清空）
 */
export interface ModelEditDraft {
  /**
   * 当前显示名称，留空保存时使用模型 ID。
   */
  label: string;

  /**
   * 正在编辑的模型 ID
   */
  model: string;

  /**
   * 正在编辑的接口基础地址
   */
  baseUrl: string;

  /**
   * 本次新输入的替代密钥（已保存密钥永不回显，默认为空）
   */
  apiKey: string;

  /**
   * 是否显式请求清除已保存密钥（提交时发送空串 apiKey: ''）
   */
  clearKey: boolean;

  /**
   * 正在编辑的代理策略
   */
  proxyMode: ProxyMode;

  /**
   * 正在编辑的独立代理地址
   */
  customProxyUrl: string;
}

/**
 * 音频导出默认参数视图模型
 */
export interface ExportSettingsConfig {
  /**
   * 默认音频格式
   */
  defaultFormat: ExportFormat;

  /**
   * 默认响度标准化目标（界面分段值）
   */
  defaultLoudness: LoudnessTarget;

  /**
   * 是否同步导出同名 .lrc 时间轴字幕
   */
  exportLrcSubtitle: boolean;
}

/**
 * 启动环境检测单项标识
 */
export type StartupCheckId = 'workspace' | 'audio' | 'llm' | 'tts';

/**
 * 启动环境检测单项状态：ready 已就绪，missing 待配置
 */
export type StartupCheckStatus = 'ready' | 'missing';

/**
 * 启动环境检测结果条目
 */
export interface StartupCheckItem {
  /**
   * 检测项稳定标识
   */
  id: StartupCheckId;

  /**
   * 检测项标题
   */
  title: string;

  /**
   * 当前状态
   */
  status: StartupCheckStatus;

  /**
   * 短状态徽标文案
   */
  statusLabel: string;

  /**
   * 当前检测详情或生效配置说明
   */
  detail: string;

  /**
   * 补充边界提示
   */
  hint: string;

  /**
   * 跳转设置处理时对应的栏目标识
   */
  targetTab: SettingsTabId;

  /**
   * 缺失项右侧动作文案
   */
  actionLabel?: string;
}

/**
 * 连通性检测返回结果
 */
export interface ConnectionTestResult {
  /**
   * 本次检测是否通过
   */
  ok: boolean;

  /**
   * 面向用户的反馈文案
   */
  message: string;
}

/**
 * 清理试听缓存、移除个人模型共用的确认提示。
 */
export interface SettingsConfirmation {
  /**
   * 弹窗标题。
   */
  title: string;
  /**
   * 操作范围说明。
   */
  message: string;
  /**
   * 确认按钮。
   */
  confirmText: string;
}
