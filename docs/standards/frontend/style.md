# 样式规范

使用 SCSS、CSS 变量和 BEM，全局样式从 [assets/styles/index.scss](../../../apps/renderer/src/assets/styles/index.scss) 统一引入。先复用现有基础组件。

## 页面与滚动

- [工作台](../../../apps/renderer/src/views/workbench/index.vue)根节点铺满工作区并隐藏溢出，内部用一个 `base-scrollbar` 滚动整页内容。
- [有声剧](../../../apps/renderer/src/views/drama-hub/index.vue)与[我的音色](../../../apps/renderer/src/views/voice-library/index.vue)使用 `page page-*`。头部和筛选区按内容占高，各自维护边距。剩余区域用 `page__body` 撑满。
- 列表把内边距放在 `base-scrollbar` 内部的内容层，滚动条贴工作区边缘。空状态在剩余区域内居中。公共布局由 [page.scss](../../../apps/renderer/src/assets/styles/modules/page.scss) 维护。

## CSS 变量主题

所有颜色、背景、边框、圆角、阴影等 Design Token 统一通过 CSS 变量维护，避免在组件内散落硬编码色值。

- 深浅色变量统一维护在 `apps/renderer/src/assets/styles/modules/theme.scss`，由根节点 `data-theme` 和 `color-scheme` 应用，组件复用同一套样式。
- 组件使用 `--color-primary` 表示品牌图形与选中态。品牌色在深色下为 `#2dd4bf`，浅色下为 `#0d8a7e`，键盘焦点通过 `--focus-ring-color` 引用该强调色。
- 主色通过 `--color-primary-light-1` 至 `-9`、`--color-primary-dark-1` 至 `-9` 分别混入 10% 至 90% 的白色、黑色。实心主按钮使用 `--color-primary-solid`、`--color-primary-solid-hover` 和 `--color-primary-contrast`，保留 `--on-primary` 用于原始主色上的图标。
- 语义变量沿用 `--body-bg-color`、`--page-bg-color`、`--header-bg-color`、`--text-color` 等约定。Electron 的窗口底色与 `--bg-canvas` 同步，由渲染端主题单测核对两处值。
- 主进程保存桌面外观偏好，首次启动默认浅色。创建窗口前应用偏好，切换时同步更新窗口和渲染端。
- **全站最小字号硬下限 `12px`**，严禁出现任何小于 `12px` 的字号（避免高分屏下的“蚊子字体”）。常规字号使用 `--font-size-sm/md/base/lg/xl`（`12、13、14、16、20px`，兼容变量 `--font-size-xs` 亦锁定为 `12px`），主视觉标题允许独立尺寸。正文和紧凑说明分别使用 `--line-height-body`、`--line-height-compact`。
- 轨道式分段选择器统一使用 `--segmented-track`、`--segmented-active`、`--segmented-edge`。在两种主题下检查悬浮、激活和键盘焦点。

## Vue 组件样式策略

| 条件           | 方式                                                         |
| -------------- | ------------------------------------------------------------ |
| 样式 ≤ 50 行   | 内联 `<style lang="scss" scoped>`                            |
| 样式 > 50 行   | 独立样式文件 `<style lang="scss" src="./index.scss" scoped>` |
| 全局样式与变量 | 集中在 `src/assets/styles/index.scss` 统一聚合               |

## 禁止样式穿透（`:deep`）

禁止在组件 `<style scoped>` 中使用 Vue 的 deep 伪类、`::v-deep`、`/deep/`、`>>>`。如需覆盖子组件或第三方 UI 组件的内部 DOM，统一收敛到全局覆盖样式模块，并使用当前组件 BEM Block 作为最外层作用域限定。

## SCSS BEM 规范

SCSS 使用 BEM 组织组件及其状态。

- Block 使用 `prefix-block`，例如 `.app-shell`。
- Element 使用 `block__element`，例如 `.app-shell__workspace`。禁止 `__a__b` 二级嵌套。
- Modifier 使用 `block--modifier` 或 `block__element--modifier`，例如 `.base-button--primary`。
- 交互伪类（`:hover`、`:focus-visible`）直接嵌套在对应 Element 内部。

## 画布与卡片

- 严禁在 60fps WebGL / Canvas 舞台画布上方大面积叠加多层 `backdrop-filter: blur()` 或高频率昂贵阴影动画。
- 面板优先用实色背景分层。工作台、作品和音色卡片沿用主题卡片底色，浅色和深色都不额外叠加边框。
