# 命名规范

## 格式总览

| 类型               | 格式                          | 示例                                      |
| ------------------ | ----------------------------- | ----------------------------------------- |
| 文件名             | kebab-case                    | `window-manager.ts`、`store-service.ts`   |
| Vue 组件（多文件） | kebab-case 目录 + `index.vue` | `line-review/index.vue`                   |
| Vue 组件（单文件） | `kebab-case.vue`              | `script-reader.vue`                       |
| 类型 / 接口        | PascalCase（无 `I` 前缀）     | `WorkspaceCommand`、`IpcBridge`           |
| 常量               | UPPER_SNAKE_CASE              | `DEFAULT_THEME_MODE`、`IPC_CHANNELS`      |
| 函数 / 变量        | camelCase                     | `createMainWindow`、`registerIpcHandlers` |
| 事件处理函数       | `handle` 前缀                 | `handlePlayToggle`、`handleScrub`         |
| Store              | `use<Domain>Store`            | `useStudioStore`                          |
| Composable         | `use<Feature>`                | `useAudioTrack`、`useDirector`            |
| CSS 变量           | `--<语义分类>-<属性>`         | `--bg-workspace`、`--color-primary`       |
| CSS 类名           | BEM（kebab-case）             | `app-shell__workspace`                    |

## 语义命名原则

`components/base/` 的公共原语统一使用 `base-*` 目录和模板标签，组件名为 `Base*`。私有辅助组件留在所属目录内。

- 变量用名词或名词短语，避免 `data`、`temp`、`flag`、`info` 等空泛命名。集合优先使用 `xxxList`，与单个实体区分。
- 布尔值以 `is`、`has`、`can` 或 `should` 开头，避免 `not` 双重否定。
- 类型不加 `I` 前缀或 `Type`、`Impl` 后缀。组件私有属性和事件类型固定命名为 `Props` 与 `Emits`。
- 缩写使用通行写法，例如 `id`、`url`、`ipc`、`fps`、`bpm`、`fft`、`glsl`、`env`、`dev`、`prod`，同一概念全仓一致。

## 函数动词

| 操作                       | 使用的动词                              |
| -------------------------- | --------------------------------------- |
| 同步读取状态或路径         | `get`                                   |
| 异步加载本地资源或远端响应 | `load`、`fetch`                         |
| 更新状态                   | `set`、`update`、`reset`                |
| 初始化与注册               | `register`、`init`、`setup`             |
| 释放与销毁                 | `dispose`、`cleanup`、`remove`、`clear` |
| 界面事件回调               | `handle<目标><动作>`                    |
