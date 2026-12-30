# 目录归属

按代码的执行位置和使用范围选择目录。进程间的数据流见[工作区边界](../../architecture/workspace.md)，文件与组件命名见[命名规范](./naming.md)。

## 顶层结构

```text
SoundRipple/
├── apps/
│   ├── main/          Electron 主进程、工作线程、独立进程和打包配置
│   └── renderer/      Rsbuild、Vue、Pinia 与音频交互
├── packages/
│   ├── preload/       预加载桥
│   └── shared/        共享契约、常量和纯函数
├── resources/brand/   品牌原稿和桌面图标
├── scripts/           开发启动与控制台
├── docs/              文档索引、架构、产品、指南与开发规范
└── AGENTS.md          编码助手入口
```

## 模块入口

- 常量、类型、工具、Store、公共组合函数和 IPC 等按领域拆分。对外由 `<domain>/index.ts` 聚合导出 `<domain>/modules/<feature>.ts`。外部代码走公开入口，模块内部用相对路径。
- 单一职责且无需拆分的目录可以直接保留一个文件。Vue 组件目录不强制创建 `index.ts`。页面或组件私有的 `composables/` 就近引用。
- `@/` 只指向当前应用的 `src/`。两个应用禁止互相导入源码。跨进程契约使用 `@soundripple/shared`。

## 共享包与预加载桥

- [共享包入口](../../../packages/shared/src/index.ts)统一导出 `types/` 和 `constants/`。IPC 通道在 `constants/modules/ipc.ts`，桥接类型在 `types/modules/electron.ts`，业务契约按领域放在同级文件。两端共用的规则保持纯函数，不能依赖 Vue、Electron 或 Node 专有类型。
- [预加载桥](../../../packages/preload/src/index.ts)只包装允许的方法和监听器。业务状态由对应应用维护。宿主、环境变量和资源声明留在各应用的 `env.d.ts`。

## 主进程

在 [apps/main/src](../../../apps/main/src/) 下按职责放置。

| 目录                             | 内容                                         |
| -------------------------------- | -------------------------------------------- |
| `main.ts`、`bootstrap/`          | 启动入口、单实例锁、就绪、退出与资源收尾     |
| `ipc/`                           | 按业务领域注册处理器，校验来源与参数         |
| `modules/`                       | 作品库协调、任务调度、编导、录制、音色与设置 |
| `agent/`                         | 文本模型的进程桥、独立工作入口和服务适配     |
| `infrastructure/`                | 窗口、偏好存储、数据库、日志、音频文件与回放 |
| `constants/`、`types/`、`utils/` | 主进程私有常量、类型与工具                   |

基础能力从 `@/infrastructure/<能力名>` 的公开入口访问，禁止反向依赖启动和 IPC 注册层。窗口与打包细节见 [Electron 规范](../backend/electron.md)。

## 渲染端

[apps/renderer](../../../apps/renderer/) 的 `build/` 放 Rsbuild 配置，`tests/unit/` 放 Rstest 用例，`env.d.ts` 维护全局声明。页面代码放在 `src/` 下。

| 目录                              | 内容                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `index.ts`、`App.vue`、`layouts/` | 应用入口、根组件、窗口布局及布局私有组件                                                                |
| `router/`、`views/`               | 按页面或工坊拆到 `router/modules/`，由 `router/index.ts` 创建路由。页面私有组件和组合函数留在对应视图内 |
| `components/base/`                | 公共基础组件入口固定为 `base-*/index.vue`，私有辅助组件由所属组件显式导入                               |
| `components/business/`            | 多处复用的业务组件                                                                                      |
| `stores/`、`composables/`         | 低频共享状态、跨组件复用的有状态逻辑                                                                    |
| `engine/`                         | 框架无关的录音、音波和 WebGL 渲染内核                                                                   |
| `assets/styles/`                  | 全局样式从 `index.scss` 汇入，主题和公共布局分模块维护                                                  |
| `constants/`、`types/`、`utils/`  | 渲染端私有常量、业务类型与纯工具                                                                        |
