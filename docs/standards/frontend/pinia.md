# Pinia 状态管理规范

## 状态归属

使用组合式 Store。在 [stores/modules](../../../apps/renderer/src/stores/modules/) 下按业务拆分，由 [stores/index.ts](../../../apps/renderer/src/stores/index.ts) 聚合导出。组件顶层调用 `useXxxStore()`，用 `storeToRefs()` 解构状态，直接解构 action。

- [作品状态](../../../apps/renderer/src/stores/modules/studio.ts)负责当前作品、单集会话及本地保存。工作区写入以保存回执为准。
- [任务状态](../../../apps/renderer/src/stores/modules/studio-tasks.ts)消费快照并响应用户操作。后台任务生命周期由主进程管理。
- Store 间避免循环依赖。能推断的 `ref` 和 `computed` 不重复标注类型。仅在单个页面使用的交互状态放在页面或其组合函数中。

## 性能与敏感数据

- Store 只接收低频状态。逐帧时间、FFT 数组和粒子坐标留在[渲染内核](./render-engine.md)，进度条按 10–15 fps 节流同步。
- 密钥交给主进程的系统安全存储。禁止把密钥写入 `localStorage` 或 Pinia 持久化插件。详见[安全规范](../common/security.md)。
