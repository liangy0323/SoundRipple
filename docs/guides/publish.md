# 发布 SoundRipple 桌面版

正式发布前核对仓库可见性。公开仓库的 Release 和附件可供所有人下载。根目录的 `pnpm package:desktop` 只做本地打包。

## 发布入口

| 入口                                                                   | 结果                                                                                                             |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 分支推送或拉取请求                                                     | [CI](../../.github/workflows/ci.yml) 在 Windows 运行质量检查和解包应用首启验证                                   |
| 推送到 main 且修改了版本说明、发布工作流、打包配置、原生探针或验收脚本 | [Release](../../.github/workflows/release.yml) 自动预演，三个平台的附件及校验清单保留 5 天，不创建标签和 Release |
| Actions → Release → Run workflow，保留 `verify_only`                   | 在选定的分支或标签上预演                                                                                         |
| 从 main 或匹配版本的标签手动运行，取消 `verify_only`，勾选 `draft`     | 上传并核验附件后保留 Release 草稿                                                                                |
| 推送 `v*` 标签，或从 main 或匹配标签手动运行且取消两项勾选             | 校验通过后正式发布。含预发布标识的版本标为 Pre-release                                                           |

手动输入的 `tag` 可留空，填写时须与仓库版本一致。手动发布绑定本次检出的提交。已有同名标签指向其他提交、已有同名 Release 或草稿时会停止。不要在保留同名草稿的情况下再推标签。核验草稿后可在 Releases 中直接发布。

## 发版前检查

1. 核对 `git status -sb`、`git remote -v`、`git tag --list 'v*'` 和 `git ls-remote --heads --tags origin`，确认分支、目标提交、标签及仓库可见性。只发布已审核的改动。首版使用仓库中的 `0.1.0`。后续版本同时修改根目录、`apps/main`、`apps/renderer`、`packages/preload` 和 `packages/shared` 的 `package.json`。
2. 在 [docs/releases](../releases) 新增 `v版本号.md`，每条更新使用 Markdown 的 `- ` 列表。脚本将条目写入发布说明和 `latest.json`。
3. 从根目录逐行执行以下命令，任意一步失败都应先排查。准备好平台原生编译环境，详见[构建指南](./build.md)。

```sh
pnpm install --frozen-lockfile
pnpm release:verify
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm package:desktop
pnpm release:smoke
pnpm release:stage
```

不要在打包期间并发改写同一工作区的 `dist/`。启动验收在临时目录运行解包应用，检测版本、平台、架构、原生探针、预加载桥和本地作品库。安装权限、系统麦克风授权、真实云服务和卸载需另行验收。

## 正式发布

审核并提交后推送 `main`。核对 GitHub Actions 中对应提交的 CI 和预演结果。若改动未自动触发预演，可在 Release 页面手动运行。确认远端 main 与本地提交一致且目标标签尚不存在，再逐行执行以下示例。将版本替换为本次版本。

```sh
git tag -a v0.1.0 -m "Release v0.1.0"
git push origin refs/tags/v0.1.0
```

只推送本次标签。保留历史标签和已发布版本。标签推送触发独立构建，使用本次运行的附件。只有发布任务使用 `contents: write` 权限和工作流内置的 `GITHUB_TOKEN`。无需在仓库配置个人访问令牌、模型密钥或签名凭据。

## 下载与验收

每台原生构建机提供两个文件，文件名中的版本不带 `v`。

| 系统                | 安装包                                | 压缩包                            |
| ------------------- | ------------------------------------- | --------------------------------- |
| Windows x64         | `SoundRipple-0.1.0-win-x64-setup.exe` | `SoundRipple-0.1.0-win-x64.zip`   |
| macOS Apple Silicon | `SoundRipple-0.1.0-mac-arm64.dmg`     | `SoundRipple-0.1.0-mac-arm64.zip` |
| macOS Intel         | `SoundRipple-0.1.0-mac-x64.dmg`       | `SoundRipple-0.1.0-mac-x64.zip`   |

另外提供六个文件的 `SHA256SUMS.txt` 和包含版本、平台、文件名、大小与摘要的 `latest.json`。清单供下载核对，客户端目前不自动更新。首版 Windows 安装包未签名，macOS 使用本地签名，未公证。下载后请先核对来源和文件摘要。

- Windows 使用 `Get-FileHash -Algorithm SHA256 -LiteralPath .\SoundRipple-0.1.0-win-x64-setup.exe`。
- macOS 使用 `shasum -a 256 SoundRipple-0.1.0-mac-arm64.dmg`，Intel 用户替换为对应文件名。

打开 [Releases](https://github.com/liangy0323/SoundRipple/releases) 核实目标标签、正式版标识和 8 个附件。GitHub 自动显示的源码包不计入这 8 个附件。

## 失败处理

- 版本不一致、缺包、压缩损坏或启动失败时，先查看失败步骤。网络或运行器瞬时异常可以重跑失败任务。源码问题应提交修复后再次预演。已推送的标签不改指向。
- 上传中断或远端摘要不一致时，检查同名草稿及提交来源，处理残留附件后再发布。脚本不会覆盖已有 Release 或自动删除草稿。
- 如果流水线在最终核对时中断，先检查 Releases 的实际状态，避免重复发布。
