# 安全与开源红线规范

## 开源边界

- 仓库仅维护桌面端。禁止混入自营计费、账号系统、私有付费 API Key 或云端商业服务端代码。
- 严禁提交 `.env` 及任何真实 API Key、Token 或私钥。

## Electron 特有安全基线

- 始终保持 `contextIsolation: true`、`nodeIntegration: false` 和 `sandbox: true`。
- `packages/preload` 仅通过 `contextBridge.exposeInMainWorld('electronAPI', ...)` 暴露最小安全 API，严禁将 `ipcRenderer`、Node `fs` / `child_process` 直接暴露给渲染进程。
- 业务 IPC 仅接受主窗口的工作台顶层页面。开发期校验 Rsbuild 的本机来源，打包后校验实际入口文件。主窗口拦截离开工作台的导航和网页发起的新窗口。
- 持久化和本地文件操作按业务能力暴露，例如 `theme.setMode`。禁止从渲染端任意指定存储键、清空应用配置或调用系统打开任意地址和路径。

## BYOK 密钥与敏感数据处理

- 第三方密钥由[主进程](../../../apps/main/src/modules/settings/secrets.ts)使用 `safeStorage.encryptStringAsync()` 加密后保存。系统安全存储不可用时拒绝保存。禁止明文落盘或写入渲染进程的 `localStorage` 和 Pinia 持久化插件。
- 凭据只在主进程中解密，按需经内部通道交给负责本次请求的独立进程。页面只读取配置状态。禁止在日志中打印密钥、录音、原稿和请求响应正文。

## XSS 与输入校验

- 模板中优先使用 `{{ }}` 渲染纯文本，避免不必要的 `v-html`。确需渲染受控富文本时必须经过严格净化并加局部 ESLint 说明。
- 外部导入数据和模型输出先校验格式、长度、编号和可选范围，再交给界面、数据库或渲染内核。书稿中的文字只作为数据处理，拒绝越界指令、非法参数和原型污染。
