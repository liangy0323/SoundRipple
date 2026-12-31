<h1 align="center">
  <img src="./resources/brand/soundripple.svg" alt="" width="42" height="42" align="absmiddle" />
  SoundRipple
</h1>

<p align="center">声漾 · 把小说做成多人有声剧的 AI 桌面工作台</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <h3><a href="https://liangy0323.github.io/SoundRipple/">🎧 在线试听</a></h3>
      <p>三部作品，免安装</p>
      <a href="https://liangy0323.github.io/SoundRipple/"><img src="./docs/images/listen.webp" alt="打开试听页，收听《许愿池的王八少女》《一剑独尊》《提前30秒》" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <h3><a href="https://github.com/liangy0323/SoundRipple/releases/latest">⬇️ 下载安装</a></h3>
      <p>Windows · macOS</p>
      <a href="https://github.com/liangy0323/SoundRipple/releases/latest"><img src="./docs/images/workbench.webp" alt="SoundRipple 工作台预览，点击下载最新版桌面应用" /></a>
    </td>
  </tr>
</table>

## 安装指南

在 [最新正式版](https://github.com/liangy0323/SoundRipple/releases/latest) 的 **Assets** 中按系统选择安装包。安装后按[首次配置](#首次配置)设置创作空间和模型。

| 系统                         | 安装包文件名结尾     |
| ---------------------------- | -------------------- |
| Windows x64                  | `-win-x64-setup.exe` |
| macOS · Apple 芯片（M 系列） | `-mac-arm64.dmg`     |
| macOS · Intel 芯片           | `-mac-x64.dmg`       |

[核心特性](#核心特性) · [创作流程](#创作流程) · [架构设计](#架构设计) · [快速开始](#快速开始) · [开发与打包](#开发与打包) · [文档导航](#文档导航)

---

## 为什么做 SoundRipple

市面上的 AI 有声工具往往陷入两个极端：要么为了低价流水线采用廉价单句 TTS 机械拼接，听感割裂；要么把原稿和资产全部锁在云端黑盒里，一旦失败或中断就重复扣费、无法追溯。

SoundRipple 围绕三条工程原则重新设计桌面端有声剧生产链路：

1. **编导与表演解耦**：文本大模型只负责阅读上下文、划分每句话的归属与表达类型（叙述 / 对白 / 心声 / 播报 / 消息 / 便条），**严禁改写或杜撰原稿，也不硬塞生硬情绪标签**；把自然呼吸、停顿与多人对手戏张力交给 **Seed Audio 1.5** 端到端演绎。
2. **双通独立复核与零漏字校验**：原稿按自然段与引号边界自动分块，初判与独立复核并发执行。模型仅返回原文编号区间，程序按 UTF-16 坐标严格对齐，任何标注缺漏都不会放行，双通分歧自动汇聚到「重点核对」供人工裁定。
3. **本地优先与计费安全**：作品、原稿版本、校对状态、音色引用与 48kHz 成片全部落在本地 SQLite（`node:sqlite`）和受管目录；启用文本模型后，首次打开待制作单集会自动提取本集正文，可能产生文本费用。剧本分析和音频录制均需单独确认，请求回执由系统密钥库加密持久化，结果不明绝不盲目重试，断网或重启后可从检查点精确续跑。

---

## 核心特性

### 1. 原稿导入、章节确认与正文提取

- 支持拖入或选择 **TXT / DOCX / Markdown**（支持整本导入或逐集添加/粘贴）。
- 自动识别中文章号、英文 `Chapter` 与文档标题层级，以原文位置区分同名章节；支持手动补标与取消标题标记。
- 整本导入保留原稿。启用聊天模型后，首次打开未制作的单集会自动标出疑似广告或附言，由你逐行核对、排除或全部保留。

### 2. AI 编导与逐句台词校对

- 内置多厂商文本模型原生协议支持：**DeepSeek、Kimi、豆包、GLM、MiniMax、Gemini、OpenAI、Claude** 及**自定义 OpenAI 兼容接口**，精准适配各型号原生思考强度档位（Thinking / Reasoning Effort）。
- 提供「**重点核对**」「**全部台词**」「**按角色看**」三种校对视图，支持点击对照原文、单句/批量改派说话人、拆开混合旁白与对白、删除非演绎句、选中台词触发局部 AI 建议以及撤销最近一步修改。
- 每部作品独立维护角色、旁白与演播设定，跨集复用；切换角色音色后，仅影响该角色出场的单集确认状态。

### 3. 我的音色与本地音色克隆工作台

- **系统音色库**：同步火山引擎系统音色目录，支持年龄/性别/关键词筛选与官方样音本地缓存离线试听。
- **音色克隆闭环（采集 → 注册 → 试听 → 版本化保存）**：
  - 支持麦克风现场录制或上传单个 WAV / MP3（2–30 秒，≤ 15 MB），内置 **AudioWorklet + WebGL 丝绸声波**实时电平反馈。
  - 集成 **Windows（.NET）** 与 **macOS（Swift）** 原生麦克风探针，检测隐私权限、设备打开状态与系统级静音。
  - 明确确认声音授权后才注册云端音色；支持跨作品绑定复用、版本验收、引用检查与安全清理。

### 4. Seed Audio 1.5 多人分轨录制与无损成片

- 自动编排单段最多 **6 个参考音色**、**10,000 字符**上限的录制清单，优先在语义句末切分并保持「心声 → 本人对白」连贯。
- 录制清单清晰区分**可沿用本地片段**、**已有回执待下载**与**本次新录**，避免重复计费。
- **零外部编解码依赖**：主进程内置纯 RIFF / PCM WAV 容器校验、无损拼接与 48kHz 成片合成，导出采用临时分块落盘 + `fsync` + **SHA-256 回读校验**的原子发布流程。

### 5. 后台任务中心、多盘工作区与桌面体验

- **持久任务队列（`StudioQueue`）**：编导、语音生成、音频下载、本地合成与 WAV 导出分资源并行调度，离开制作台继续运行，重启应用后按检查点安全恢复。
- **创作空间与无损跨盘迁移**：支持自定义独立创作数据目录（Windows 安装向导与 macOS 首次启动均可选盘），设置中心内置流式迁移、SHA-256 逐文件校验、单作品异常隔离与回收站级旧数据清理。
- **深浅双主题与渲染引擎**：支持浅色 / 深色主题切换动画，集成 WebGL 渲染球（`crystalized-ball`）与实时声波渲染内核（`voice-wave`），逐帧绘制脱离 Vue 响应式与 Pinia 状态树。

---

## 创作流程

```mermaid
flowchart LR
  A["1. 导入原稿<br/>TXT / DOCX / MD"] --> B["2. 章节与原稿确认<br/>单集正文提取 + 人工核对"]
  B --> C["3. 角色与音色<br/>系统音色 / 麦克风克隆"]
  C --> D["4. AI 编导与校对<br/>双通并发识别 + 重点核对"]
  D --> E["5. 确认范围并录制<br/>Seed Audio 1.5 分段生成"]
  E --> F["6. 本地合成与导出<br/>48kHz 无损 WAV 成片"]
```

---

## 架构设计

SoundRipple 采用 **Electron 多进程 + 工作线程隔离架构**，将高频 UI 渲染、SQLite 串行事务、LLM 编导与外部付费语音请求彻底解耦：

```mermaid
flowchart TB
  subgraph Renderer["Renderer 进程 (apps/renderer)"]
    UI["Vue 3.5 + Pinia + Vue Router"]
    Engine["WebGL / AudioWorklet 渲染内核<br/>crystalized-ball · voice-wave"]
  end

  Preload["Preload 桥 (packages/preload)<br/>受限 window.electronAPI"]
  Shared["Shared 共享包 (packages/shared)<br/>IPC 常量 · 契约类型 · 纯规则函数"]

  subgraph Main["Main 主进程 (apps/main)"]
    IPC["IPC 路由 & Zod 参数校验"]
    Settings["设置服务 & OS safeStorage 密钥库"]
    Mic["原生麦克风探针 (Win C# / macOS Swift)"]
  end

  subgraph Workers["隔离工作线程与子进程"]
    WS["Workspace Worker Thread<br/>node:sqlite (v6 · 22 表) + StudioQueue"]
    Agent["AI Director Worker<br/>多厂商文本协议 · 双通编导分析"]
    Clone["Voice Clone Worker<br/>授权注册 · 状态轮询 · 试听"]
    Rec["Recording UtilityProcess (单次隔离)<br/>Seed Audio 1.5 生成 / 签名链接下载"]
  end

  UI <--> Preload
  Engine -.-> UI
  Preload <--> IPC
  Shared -.-> UI
  Shared -.-> Preload
  Shared -.-> Main
  IPC --> Settings
  IPC --> Mic
  IPC <--> WS
  WS <--> Agent
  IPC <--> Clone
  WS <--> Rec
```

### 核心工程亮点

| 维度                   | 实现方式                                                                                                                            | 源码入口                                                                                                                                      |
| :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| **进程与密钥隔离**     | 渲染端无文件系统/数据库/密钥权限；下载进程仅接收限时签名链接，不接触方舟 API Key，且严格校验目标域名并禁用重定向                    | [packages/preload/src/index.ts](./packages/preload/src/index.ts)、[provider-worker.ts](./apps/main/src/modules/production/provider-worker.ts) |
| **双数据库职责分离**   | 应用数据目录存放设置库（`settings.sqlite`），创作目录存放独立作品库（`soundripple.sqlite`，Schema v6 共 22 张业务表）与内容寻址附件 | [database/connection.ts](./apps/main/src/infrastructure/database/connection.ts)、[database.md](./docs/architecture/database.md)               |
| **防重复计费与恢复**   | 发送前落库登记尝试，收到回执后以系统密钥加密保存；超时或中断标为 `unknown` 阻塞核账，禁止静默重发                                   | [studio-tasks/recording.ts](./apps/main/src/modules/studio-tasks/recording.ts)、[task-queue.md](./docs/architecture/task-queue.md)            |
| **纯本地无损音频链路** | 逐块校验 RIFF/WAVE 头与帧对齐，按实际采样帧数计算时长并无损拼接，SHA-256 原子另存外部 WAV                                           | [audio/wave.ts](./apps/main/src/infrastructure/audio/wave.ts)、[audio/export.ts](./apps/main/src/infrastructure/audio/export.ts)              |

---

## 目录结构

```text
SoundRipple/
├── apps/
│   ├── main/                      # Electron 主进程与后台工作单元
│   │   ├── build/                 # 原生麦克风探针编译脚本与 NSIS/macOS 打包配置
│   │   ├── src/
│   │   │   ├── agent/             # AI 编导工作进程与多厂商文本协议层
│   │   │   ├── bootstrap/         # 应用启动、单实例与生命周期管理
│   │   │   ├── infrastructure/    # SQLite 迁移/仓库、WAV 编解码导出、窗口、日志、回放
│   │   │   ├── ipc/               # 模块化 IPC 注册与统一校验
│   │   │   └── modules/           # director / production / studio-tasks / voice-clone / workspace / settings
│   │   └── tests/unit/            # Node 原生单元测试与离线回放测试
│   └── renderer/                  # Vue 3 + Rsbuild 渲染端应用
│       ├── src/
│       │   ├── components/        # base 基础组件与 business 业务组件
│       │   ├── engine/            # WebGL 渲染球、丝绸声波与 AudioWorklet 录音内核
│       │   ├── stores/            # Pinia 状态管理
│       │   └── views/             # workbench / drama-hub / drama-workspace / chapter-review / episode-studio / voice-library
│       └── tests/unit/            # Rstest 渲染端组件与流程单元测试
├── packages/
│   ├── preload/                   # contextBridge 安全预加载脚本
│   └── shared/                    # 跨进程 IPC 通道、类型契约、模型预设与文本纯函数
├── resources/brand/               # 应用品牌 SVG / PNG / ICO 图标资源
├── scripts/                       # 本地一键联动开发启动脚本
└── docs/                          # 设计说明、架构文档、使用指南与工程规范
```

---

## 快速开始

### 环境要求

- **Node.js**：`>= 24.0.0`（仓库提供 [`.nvmrc`](./.nvmrc)，原生使用 `node:sqlite`）
- **pnpm**：`>= 12.0.0`（推荐启用 Corepack 或使用 `pnpm@12.26.0`）
- **原生麦克风探针编译工具**（主进程构建时自动调用）：
  - **Windows**：系统自带 .NET Framework `csc.exe`
  - **macOS**：Xcode Command Line Tools（`xcrun swiftc`）

### 安装与启动

```bash
git clone https://github.com/liangy0323/SoundRipple.git
cd SoundRipple
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 会依次编译 `@soundripple/shared`、`@soundripple/preload` 与 `@soundripple/main`，启动 Rsbuild 开发服务器，就绪后自动拉起 Electron 桌面窗口。

> 如果默认端口 `3188` 被占用，可指定自定义端口启动：
>
> - **Windows PowerShell**：`$env:RENDERER_DEV_PORT='3189'; pnpm dev`
> - **macOS / Linux**：`RENDERER_DEV_PORT=3189 pnpm dev`

### 首次配置

1. **选择创作空间**：首次启动按引导选择本地工作目录（建议独立磁盘空文件夹，用于存放作品库与受管音频）。未配置任何云端密钥即可浏览工作台、作品管理与本地功能。
2. **配置文本编导模型**：进入「设置中心 → 模型管理」，选择预设厂商（DeepSeek / 豆包 / Kimi / GLM / MiniMax / Gemini / OpenAI / Claude）或自定义兼容端点，填入 API Key 并测试连通。
3. **配置火山引擎语音服务**：进入「设置中心 → 语音服务」：
   - **火山方舟北京地域 API Key**：用于音色克隆注册、试听生成与 Seed Audio 1.5 整集录制（[获取入口](https://console.volcengine.com/ark/region:cn-beijing/apiKey)）。
   - **AK / SK（具查询权限）**：用于同步系统音色目录（[访问控制](https://console.volcengine.com/iam)）。
4. **网络代理（可选）**：支持直连、全局代理或按服务独立代理；所有密钥均通过操作系统密钥库加密存储，不写入明文配置文件。

---

## 开发与打包

在仓库根目录执行以下命令：

| 命令                   | 说明                                                                |
| :--------------------- | :------------------------------------------------------------------ |
| `pnpm dev`             | 启动全栈本地开发（渲染端支持 HMR，修改主进程/共享包后重启）         |
| `pnpm dev:verbose`     | 以完整日志模式启动本地开发                                          |
| `pnpm typecheck`       | 构建共享包并对 `preload`、`renderer`、`main` 执行完整类型检查       |
| `pnpm lint`            | 运行 ESLint 10 代码与跨目录边界规范检查                             |
| `pnpm format:check`    | 运行 Prettier 格式校验                                              |
| `pnpm test`            | 运行 `shared`、`renderer`（Rstest）与 `main`（`node:test`）全部测试 |
| `pnpm build`           | 按依赖顺序构建全部 4 个包到各自 `dist/`                             |
| `pnpm package:desktop` | 完整构建并通过 `electron-builder` 在 `release/` 生成本机安装包      |

### 桌面打包

在 [GitHub Releases](https://github.com/liangy0323/SoundRipple/releases) 中按系统和芯片选择下载包。每版附带 `SHA256SUMS.txt` 和 `latest.json`。详见[发布与验证](./docs/guides/publish.md)。

`pnpm package:desktop` 仅在本机生成当前平台的安装包和 ZIP 压缩包。

- **Windows x64**：NSIS 安装向导（支持自定义程序目录与创作数据目录）
- **macOS Apple Silicon / Intel**：分别提供对应架构的 DMG 镜像和 ZIP 包。首版采用本地签名，未公证。

> 离线编导与分段回归测试支持通过环境变量 `SOUNDRIPPLE_BASELINE_DIR` 挂载本地评测材料；未配置时自动跳过且不影响常规单元测试，详见[构建与验证](./docs/guides/build.md)。

---

## 技术栈

[![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Vue](https://img.shields.io/badge/Vue-3.5-4FC08D?logo=vuedotjs&logoColor=white)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Rsbuild](https://img.shields.io/badge/Rsbuild-2.3-FF8B00)](https://rsbuild.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)](https://nodejs.org/api/sqlite.html)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-555555)](#桌面打包)

| 层级               | 技术选型                                                                                                      |
| :----------------- | :------------------------------------------------------------------------------------------------------------ |
| **桌面框架**       | Electron 45 · `electron-builder` 26 · `electron-store` 11                                                     |
| **前端界面**       | Vue 3.5 · TypeScript 6.0 · Pinia 4.1 · Vue Router 5.6 · Rsbuild 2.3 · Sass · Lucide Vue · Cropper.js          |
| **视觉与音频内核** | 自定义 WebGL Shader（渲染球 / 丝绸声波）· AudioWorklet · 原生 C#/Swift 麦克风探针 · 纯 Node.js PCM/WAV 合成器 |
| **数据与网络**     | Node.js 24 原生 `node:sqlite` · `undici` 7 · `zod` 4                                                          |
| **语音与文本 AI**  | 火山引擎方舟 **Seed Audio 1.5**（48kHz 多参考音演播 + 音色克隆）· 多厂商原生 LLM 协议适配                     |
| **工程化与测试**   | pnpm Workspace & Catalog · Rstest · `node:test` · ESLint 10 · Prettier · Husky · Commitlint                   |

---

## 文档导航

仓库在 [`docs/`](./docs/README.md) 中维护了完整的设计、架构与工程规范文档：

- **产品设计**：[有声剧创作流程](./docs/design/drama.md) · [我的音色与克隆](./docs/design/voice.md) · [设置中心与模型配置](./docs/design/settings.md)
- **系统架构**：[工作区与进程边界](./docs/architecture/workspace.md) · [作品库与数据模型](./docs/architecture/database.md) · [后台任务与异常恢复](./docs/architecture/task-queue.md)
- **开发指南**：[本地开发](./docs/guides/local-development.md) · [工作目录与迁移](./docs/guides/storage.md) · [构建、测试与打包](./docs/guides/build.md)
- **工程规范**：[协作约定 (AGENTS.md)](./AGENTS.md) · [文档总索引](./docs/README.md)

---

## 贡献与反馈

欢迎提交 Issue 反馈问题与建议，或发起 Pull Request 参与改进。提交代码前请阅读[文档总索引](./docs/README.md)中的工程规范，并确保本地通过：

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```
