# 渲染内核与性能

适用于 [apps/renderer/src/engine](../../../apps/renderer/src/engine/)。当前入口包括[录音与音波](../../../apps/renderer/src/engine/voice-wave/)、[制作进度粒子动效](../../../apps/renderer/src/engine/crystal-dust/)和[球体动效](../../../apps/renderer/src/engine/crystalized-ball/)。

## 依赖与帧循环

- 渲染逻辑使用纯 TypeScript，禁止引入 `vue`、`pinia`、`vue-router` 和 `electron`。内核不参与 Vue 自动导入。跨进程输入采用 `@soundripple/shared` 声明的普通对象。
- 逐帧时间、频谱和粒子坐标保存在普通对象中，用 `requestAnimationFrame` 驱动。通过回调向界面同步低频状态，进度显示按 10–15 fps 节流。详见 [Pinia 规范](./pinia.md)。
- 大型 WebGL 着色器按需加载。画布上方避免大面积叠加多层 `backdrop-filter: blur()` 和高开销阴影动画。
- 耗时工作与窗口隔离。编导交给独立进程，采集使用 [AudioWorklet](../../../apps/renderer/src/engine/voice-wave/capture.worklet.js)，离线频谱与节拍分析使用 Web Worker。

## 可定位的场景渲染

以下约束适用于需要任意时间跳转或离线逐帧输出的场景。当前有声剧的 [WAV 另存](../../design/drama.md#录制恢复与导出)只处理已有音频文件。

- 以 `renderAt(timeSec, audioFrame, scene)` 为唯一入口。相同输入应产生相同结果。禁止依赖系统时钟或上一帧的累加状态，随机序列使用固定种子预生成。
- 帧数据通过 `MessagePort` 直接传递二进制 `ArrayBuffer`，禁止 Base64 和 JSON 帧传输。最多允许 6 帧在途，收到消费确认后再继续生产。
- 使用 FFmpeg 时放在独立子进程，取消或退出时清理子进程和未完成资源。

## 资源释放

卸载组件、切换画幅或着色器时，停止帧循环，释放 WebGL Program、Buffer、Texture 和音频上下文。录音结束还要关闭媒体轨道、音频节点和端口。内置特效和着色器保留自有来源，禁止搬运付费特效或商业 Shader 源码。
