/**
 * 选择器与分段控件以 value 作为稳定标识，显示文案可以单独修改。
 */
export interface ControlOption {
  /**
   * 项目唯一值，同时用作 v-model 返回值。
   */
  value: string;
  /**
   * 展示给用户的选项名称。
   */
  label: string;
  /**
   * 禁用项仍展示，但无法通过鼠标或键盘选中。
   */
  disabled?: boolean;
}

/**
 * 状态提示的语义，同时决定配色和图标。
 */
export type FeedbackTone = 'info' | 'success' | 'warning' | 'danger';

/**
 * v-loading 接受布尔开关，也可以直接传入局部遮罩的显示选项。
 */
export type LoadingBinding =
  | boolean
  | {
      /**
       * 球体下方的任务阶段。
       */
      text?: string;
      /**
       * 遮罩底色，可传 CSS 变量或透明色。
       */
      background?: string;
      /**
       * 球体画布边长，单位为像素。
       */
      size?: number;
      /**
       * 关闭后保留静态球体。
       */
      animated?: boolean;
    };

declare module 'vue' {
  /**
   * 为模板中的全局指令提供类型检查。
   */
  interface GlobalDirectives {
    /**
     * 当前容器的加载遮罩。
     */
    vLoading: typeof import('@/components/base/base-crystal-loading/directive').vLoading;
  }
}
