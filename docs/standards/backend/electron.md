# Electron 开发规范

目录职责见[目录归属](../common/directory.md#主进程)。处理窗口、文件、权限或凭据时同时遵守[安全规范](../common/security.md)。

## 启动与通信

1. [main.ts](../../../apps/main/src/main.ts) 只调用启动函数。单实例锁、服务初始化、IPC 注册、打开窗口和退出收尾由 [bootstrap](../../../apps/main/src/bootstrap/) 负责。
2. 处理器按业务域拆分到 `ipc/modules/*.ts`，由 [ipc/index.ts](../../../apps/main/src/ipc/index.ts) 统一注册。使用 [handleRendererRequest](../../../apps/main/src/ipc/modules/handle-renderer-request.ts) 校验请求来源并关联开发日志。参数通过校验后委托业务模块执行。
3. [预加载桥](../../../packages/preload/src/index.ts) 通过 `contextBridge.exposeInMainWorld('electronAPI', bridge)` 暴露最小能力。按 `window`、`theme`、`app`、`file`、`settings`、`voices`、`workspace` 和 `tasks` 分组。事件使用专用订阅方法并返回注销函数。需要传递 `MessagePort` 时只做原生透传。
4. [IPC 通道](../../../packages/shared/src/constants/modules/ipc.ts)和 [IpcBridge](../../../packages/shared/src/types/modules/electron.ts) 在共享包中统一声明，新增方法同步更新两端和测试。

## 进程与资源

- 窗口创建前应用保存的主题底色，收到 `ready-to-show` 再显示。主进程负责保存窗口位置和处理多显示器变化。
- AI 编导由 [bridge.ts](../../../apps/main/src/agent/modules/bridge.ts) 按需执行 `utilityProcess.fork(getAgentWorkerPath())`。[worker.ts](../../../apps/main/src/agent/worker.ts) 在独立进程运行，避免阻塞主进程和冷启动。
- 退出前处理在途任务、检查点、工作线程和独立进程。取消和异常分支同样回收监听器、文件句柄和子进程。macOS 关闭最后一个窗口与退出应用分别处理。

## 编译与打包

- 主进程输出 CommonJS，经 `tsc-alias` 还原别名。预加载包用 tsc 生成声明，esbuild 将共享常量与桥接代码打成单个 CommonJS 文件。`electron` 由沙箱运行时提供。
- [electron-builder](../../../apps/main/electron-builder.yml) 通过 `extraResources` 包含品牌资源、预加载产物和渲染端页面。编导工作入口随主进程打包。原生工具配置 `asarUnpack`，由[路径工具](../../../apps/main/src/utils/modules/paths.ts) 区分开发和打包位置。
- 品牌原稿为 [soundripple.svg](../../../resources/brand/soundripple.svg)。更新时在同目录导出同名的 1024 × 1024 透明 PNG 与多尺寸 ICO，同步[渲染端副本](../../../apps/renderer/src/assets/images/soundripple.svg)和[页签图标](../../../apps/renderer/public/favicon.ico)。安装验证见[桌面打包](../../guides/build.md#桌面打包)。
