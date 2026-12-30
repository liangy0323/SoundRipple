# 工程配置规范

## 工具链与依赖

- Node.js 使用 [24](../../.nvmrc) 或更高版本。pnpm 版本以[根清单](../../package.json)的 `packageManager` 为准，最低要求见 `engines`。
- [pnpm-workspace.yaml](../../pnpm-workspace.yaml) 管理 `apps/*` 和 `packages/*`。第三方依赖版本统一在默认 `catalog` 声明，各包使用 `catalog:`，内部依赖使用 `workspace:*`。全仓 TypeScript 版本保持一致并开启严格检查。
- 从[本地开发](../guides/local-development.md)启动。编译、测试和 `pnpm package:desktop` 的实际顺序见[构建与验证](../guides/build.md)。

## 路径与检查

| 范围     | 配置与约束                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------- |
| 主进程   | [tsconfig](../../apps/main/tsconfig.json) 中的 `@/*` 指向本应用 `src/*`，构建后用 `tsc-alias` 还原路径                      |
| 渲染端   | [tsconfig](../../apps/renderer/tsconfig.json) 与 [Rsbuild](../../apps/renderer/build/rsbuild.base.config.ts) 的别名保持一致 |
| 格式     | [.prettierrc](../../.prettierrc) 统一两空格、单引号、分号、LF 和 120 列，忽略项见 [.prettierignore](../../.prettierignore)  |
| 静态检查 | [ESLint](../../eslint.config.mjs) 使用 Flat Config，检查 TypeScript、Vue 单文件结构、应用间依赖和引擎隔离                   |

自动导入的运行时符号和模板基础组件由构建配置提供，类型用 `import type`。构建生成的 `auto-imports.d.ts`、`components.d.ts` 随源码维护，保证干净检出可以执行类型检查。不要手改生成内容。

## 开发日志

只有从根目录执行 `pnpm dev` 且 [ENABLE_DEV_LOGS](../../apps/main/src/constants/modules/app.ts) 开启时，未打包的主进程才会向 `.log/YYYY-MM-DD.jsonl` 追加日志。独立启动渲染端、`pnpm dev:verbose` 和安装版不会开启该文件日志。

业务事件使用 [logDiagnostic](../../apps/main/src/infrastructure/logging/index.ts)，按白名单记录标识、耗时和计数。禁止写入密钥、原稿、完整路径和请求响应正文。`.log/` 保持在 Git 忽略列表中。

## 提交规范

遵循 Conventional Commits，格式为 `type(scope?): subject`。允许 `feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`。使用 Husky、[commitlint](../../commitlint.config.mjs) 和根清单中的 lint-staged 配置。
