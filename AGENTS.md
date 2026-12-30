# SoundRipple 协作约定

先看[文档索引](./docs/README.md)，按任务查阅对应的[开发规范](./docs/README.md#按任务查规范)。改动前核对当前分支、工作区和相关实现，保留已有修改。

- 进程职责和依赖方向见[工作区边界](./docs/architecture/workspace.md)。变更 IPC 时同步更新共享契约、预加载桥和主进程校验。
- 有声剧以[创作流程](./docs/design/drama.md)为准。AI 编导负责判断谁在说什么，声音表演交给 Seed Audio 1.5。保留原稿与人工校对结果。
- 遵守[安全规范](./docs/standards/common/security.md)。区分本机验证、模拟服务和真实请求。上传用户材料或产生费用前确认授权范围。
- 完成前按[自查清单](./docs/standards/common/code-review.md)和[构建与验证](./docs/guides/build.md)核对改动。涉及桌面行为时注明已验证的平台和未覆盖项。
