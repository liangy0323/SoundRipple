# 工作区边界

SoundRipple 由两个应用和两个共享包组成。应用之间通过预加载桥通信。目录与新增文件的归属见[目录规范](../standards/common/directory.md)。

| 位置                                                    | 负责                                                     | 不负责                                 |
| ------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------- |
| [apps/renderer](../../apps/renderer/src/)               | Vue 页面、路由、Pinia、录音与回放交互                    | 直接访问文件系统、数据库或已保存的密钥 |
| [packages/preload](../../packages/preload/src/index.ts) | 把有限的业务方法和事件包装为 `window.electronAPI`        | 业务校验、任务调度、公开通用 IPC       |
| [apps/main](../../apps/main/src/)                       | 窗口、系统权限、设置、存储、工作线程与服务进程的生命周期 | 持有页面状态或直接驱动 DOM             |
| [packages/shared](../../packages/shared/src/)           | IPC 通道、公共类型和两端共用的纯函数                     | 依赖 Vue、Electron 或 Node 专有环境    |

## 一次整本导入如何落库

1. [章节确认页](../../apps/renderer/src/views/chapter-review/)保存当前目录与复核选择。[共享清洗规则](../../packages/shared/src/constants/modules/manuscript.ts)依据原文位置计算预览。
2. [作品状态](../../apps/renderer/src/stores/modules/studio.ts)把操作转成业务命令。确认生成时只提交作品标识、目录位置和勾选的候选编号。
3. [工作区 IPC](../../apps/main/src/ipc/modules/workspace.ts)校验来源和参数，由[工作区管理器](../../apps/main/src/modules/workspace/manager.ts)转交[工作线程](../../apps/main/src/modules/workspace/worker.ts)。
4. [分集写入](../../apps/main/src/infrastructure/database/manuscript.ts)用库内原稿复核目录并重算正文，按原文顺序创建剧集。页面收到保存结果后再更新列表。数据库与受管文件的关系见[作品库](./database.md)。

## 耗时工作放在哪里

- [编导进程](../../apps/main/src/agent/worker.ts)处理剧本分析、说话人建议和杂讯复核。主进程按需提供当前连接，结果按任务和输入版本核验。
- [音色服务](../../apps/main/src/modules/voice-clone/service.ts)管理注册、试听与恢复。[录制服务](../../apps/main/src/modules/production/provider.ts)负责分段语音生成和下载。两者的进度和重试条件各自独立。
- [后台任务](./task-queue.md)从检查点恢复编导、录制和导出。页面卸载只释放视图资源。工作区切换先排空写入，再关闭旧库。
- [渲染内核](../../apps/renderer/src/engine/)处理录音、波形与 WebGL 效果。组件负责挂载和释放，逐帧状态不进入 Pinia。

## 修改跨进程能力

依次核对[通道常量](../../packages/shared/src/constants/modules/ipc.ts)、[桥接类型](../../packages/shared/src/types/modules/electron.ts)、[预加载实现](../../packages/preload/src/index.ts)和[主进程注册](../../apps/main/src/ipc/index.ts)。变更订阅时同时检查解除监听、窗口重开和旧响应丢弃。具体约束见 [Electron](../standards/backend/electron.md) 与[安全规范](../standards/common/security.md)。
