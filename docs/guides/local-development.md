# 本地开发

在包含 [package.json](../../package.json) 和 [pnpm-workspace.yaml](../../pnpm-workspace.yaml) 的仓库根目录运行。Node.js 使用 [24](../../.nvmrc)，pnpm 使用根清单 `packageManager` 指定的版本。

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm dev
```

[启动脚本](../../scripts/dev.mjs) 依次编译共享包、预加载桥和主进程，启动 Rsbuild，等页面就绪后打开 Electron。首次启动按提示[选择创作空间](./storage.md)。工作台、作品列表和设置可在未配置模型时打开。

## 开发时看哪里

- Vue 页面由 Rsbuild 热更新。修改主进程、预加载桥或共享包后，停止并重新运行 `pnpm dev`。
- 需要查看各包完整输出时使用 `pnpm dev:verbose`。关闭当前开发进程后再启动另一个实例。
- 文本编导与音色服务分别在[设置中心](../design/settings.md)配置。检查页面和本地存储无需提交真实稿件。

## 常见问题

| 现象                         | 检查方式                                                                                                                                                    |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 默认端口 3188 被占用         | 先确认是否已有实例。PowerShell 运行 `$env:RENDERER_DEV_PORT='3189'` 后执行 `pnpm dev`，macOS 运行 `RENDERER_DEV_PORT=3189 pnpm dev`                         |
| 主进程编译时找不到麦克风工具 | [构建脚本](../../apps/main/build/microphone.mjs) 在 Windows 使用 .NET Framework 的 `csc.exe`，在 macOS 使用 `xcrun swiftc`。核对本机编译工具和路径          |
| 打开后找不到原作品           | 核对开发版和安装版、已登记的磁盘和目录，按[异常恢复](./storage.md#异常与恢复)处理                                                                           |
| 操作失败需要定位             | 开发日志写在仓库根目录 `.log/YYYY-MM-DD.jsonl`。用 `sessionId` 查一次启动，用 `traceId` 查一次 IPC。开关和写入范围见[工程配置](../standards/engineering.md) |
