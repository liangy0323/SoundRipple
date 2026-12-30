# 构建与验证

从仓库根目录运行[项目脚本](../../package.json)。各命令可独立执行。

| 命令                | 检查范围                                                           |
| ------------------- | ------------------------------------------------------------------ |
| `pnpm typecheck`    | 先构建共享包，再用 tsc 和 vue-tsc 检查预加载桥、渲染端和主进程     |
| `pnpm lint`         | ESLint 代码规则、Vue 结构和跨目录依赖                              |
| `pnpm format:check` | Prettier 检查源码、样式、配置与 Markdown                           |
| `pnpm test`         | 共享包和渲染端运行 Rstest，主进程构建后运行 Node 测试              |
| `pnpm build`        | 依次构建 shared、preload、main、renderer，各包输出到自身的 `dist/` |

## 按改动验证

- 页面和交互用 `pnpm dev` 从实际入口走一遍，检查深浅主题、最小窗口、键盘焦点和返回后的状态。
- 原稿与音频处理先用虚构短稿和隔离作品库。核对说话人、文字顺序、版本、关闭重开和失败后重试。模拟响应只能验证处理流程。
- [编导回放](../../apps/main/tests/unit/director.test.mjs)与[分段回放](../../apps/main/tests/unit/production.test.mjs)共用可选的本机材料目录 `SOUNDRIPPLE_BASELINE_DIR`。原稿和标注文件可由 `SOUNDRIPPLE_BASELINE_SOURCE`、`SOUNDRIPPLE_BASELINE_FIXTURE` 指定。未配置目录时这两项会跳过，查看测试汇总中的跳过数量。
- 只改文档时检查相对链接、源码位置、脚本名称和格式。移动文件后搜索旧路径，连同源码里的引用一起更新。

## 桌面打包

[GitHub Release 操作与验收](./publish.md)涵盖发布标签、三平台打包和下载校验。

运行 `pnpm package:desktop`。脚本先构建，再由 [electron-builder](../../apps/main/electron-builder.yml) 在本机生成 `release/` 产物，关闭自动发布。

| 平台    | 安装包 | 安装后重点检查                                                                                  |
| ------- | ------ | ----------------------------------------------------------------------------------------------- |
| Windows | NSIS   | [创作目录选择](../../apps/main/build/installer.nsh)、中文和空格路径、任务栏图标、麦克风隐私权限 |
| macOS   | DMG    | 卷访问、麦克风授权、Dock 图标、关窗重开和退出                                                   |

安装后用同一部测试作品检查导入、校对、任务恢复、播放与 WAV 另存。记录实际验证的平台、安装方式和用例范围。
