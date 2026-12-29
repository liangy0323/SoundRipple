/**
 * 按模型实际支持的档位设置思考强度。
 */
export type ThinkingEffort = 'off' | 'on' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * 输入栏展示的模型配置，由使用页面维护。
 */
export interface AiPromptModel {
  /**
   * 模型配置的唯一标识。
   */
  id: string;
  /**
   * 服务商标识用于展示对应的矢量标志。
   */
  provider: string;
  /**
   * 工具栏中的显示名称。
   */
  name: string;
  /**
   * 发送时使用的模型标识。
   */
  model: string;
  /**
   * 按思考强度升序排列，空数组表示不可调节。
   */
  levels: readonly ThinkingEffort[];
  /**
   * 未指定偏好时的参考档位，不作为用户选择发送。
   */
  defaultLevel?: ThinkingEffort;
  /**
   * 当前配置的偏好，空值表示沿用模型默认值。
   */
  effort: ThinkingEffort | null;
}

/**
 * 发送时的模型与思考偏好快照。
 */
export interface AiPromptSendOptions {
  /**
   * 当前模型配置的标识。
   */
  providerId: string;
  /**
   * 请求使用的模型标识。
   */
  model: string;
  /**
   * 空值表示不指定思考强度。
   */
  effort: ThinkingEffort | null;
}
