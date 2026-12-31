# SoundRipple 开发文档

首次运行看[本地开发](./guides/local-development.md)，提交或打包前看[构建与验证](./guides/build.md)。编码助手从仓库根目录的 [AGENTS.md](../AGENTS.md) 进入。

## 发布桌面版

发布桌面版请看[GitHub Release 操作与验收](./guides/publish.md)。

## 发布试听页

1. 首次发布前，在仓库的 **Settings → Pages → Build and deployment** 中将 **Source** 设为 **GitHub Actions**。
2. 用浏览器打开 [site/index.html](../site/index.html) 核对作品顺序和播放效果。封面已内嵌，音频从腾讯云 COS 加载。`site/` 下只放可公开访问的网页资源。
3. 将页面修改推送到 `main` 后，[Pages 工作流](../.github/workflows/pages.yml) 会单独部署 `site/`。需要补发时，在 **Actions → Pages → Run workflow** 选择 `main`。
4. 打开[在线试听页](https://liangy0323.github.io/SoundRipple/)，确认三部作品能切换、播放和拖动进度。更新页面无需创建版本标签。

## 按功能找文档

| 要解决的问题                             | 先读                                      | 实现与排查                                  |
| ---------------------------------------- | ----------------------------------------- | ------------------------------------------- |
| 导入原稿、提取正文、分集、选角与台词校对 | [有声剧](./design/drama.md)               | [作品库与版本](./architecture/database.md)  |
| 编导进度、后台录制、失败恢复与成品导出   | [单集制作](./design/drama.md#单集制作)    | [后台任务](./architecture/task-queue.md)    |
| 同步音色、麦克风录制、克隆与试听         | [我的音色](./design/voice.md)             | [服务与凭据](./design/settings.md#语音服务) |
| 首次启动、切换磁盘、作品无法打开         | [设置中心](./design/settings.md)          | [工作目录与迁移](./guides/storage.md)       |
| 确认应用、共享包和工作线程的职责         | [工作区边界](./architecture/workspace.md) | [目录归属](./standards/common/directory.md) |

## 按任务查规范

| 任务                           | 先读                                              | 需要时再读                                                                               |
| ------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 新建目录、模块或组件           | [目录归属](./standards/common/directory.md)       | [命名](./standards/common/naming.md)                                                     |
| 新增公共方法或共享契约         | [TypeScript](./standards/common/typescript.md)    | [中文注释](./standards/common/comment.md)                                                |
| 开发页面、组件与主题           | [Vue](./standards/frontend/vue.md)                | [样式与布局](./standards/frontend/style.md)、[Pinia](./standards/frontend/pinia.md)      |
| 调整录音波形、WebGL 与高频交互 | [渲染性能](./standards/frontend/render-engine.md) | [Pinia](./standards/frontend/pinia.md)                                                   |
| 修改窗口、IPC、文件与密钥      | [Electron](./standards/backend/electron.md)       | [安全](./standards/common/security.md)、[错误处理](./standards/common/error-handling.md) |
| 修改依赖、构建或提交代码       | [工程配置](./standards/engineering.md)            | [自查清单](./standards/common/code-review.md)                                            |

## 维护方式

`design/` 记录用户能做什么，`architecture/` 说明数据和进程如何配合，`guides/` 提供操作步骤，`standards/` 统一维护开发规范。每条约定只在一处详述，其他页面使用相对链接。行为变更时同步更新对应专题和验证方法。
