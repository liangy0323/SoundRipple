# 作品库与文件

一个工作区共用一份 `soundripple.sqlite`。页面提交业务命令，[工作区线程](../../apps/main/src/modules/workspace/worker.ts)串行读写作品库，返回保存结果或[作品快照](../../apps/main/src/infrastructure/database/snapshot.ts)。窗口不直接执行 SQL，也不指定库内文件路径。

## 先分清两份数据库

| 位置           | 内容                                                                                             | 排查入口                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| 应用数据目录   | 开发版 `settings-dev.sqlite`、正式版 `settings.sqlite`，保存工作区位置、模型配置和系统音色目录等 | [设置库入口](../../apps/main/src/modules/settings/index.ts)、[设置表](../../apps/main/src/modules/settings/schema.ts)                   |
| 当前作品库目录 | `soundripple.sqlite` 保存作品、音色版本和制作记录，`assets/` 保存原件、封面和音频                | [工作区定位](../../apps/main/src/modules/workspace/manager.ts)、[作品库连接](../../apps/main/src/infrastructure/database/connection.ts) |

遇到作品列表为空，先核对开发版或正式版、`workspace_location` 和实际磁盘。已登记的库必须存在且非空。登记了身份标识时还要匹配 `.soundripple-id`。不要通过新建同名空库恢复旧目录。

## 表与版本

当前版本为 6，共 22 张业务表。表结构按下列迁移顺序累积，约束和索引以对应文件为准。

| 版本                                                              | 新增表                                                                                                                             | 职责                                           |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| [1](../../apps/main/src/infrastructure/database/schema.ts)        | `dramas`、`characters`、`episodes`、`episode_sources`、`manuscripts`、`chapters`、`activity`、`voices`、`voice_versions`、`assets` | 作品、分章、原稿版本、创作记录、选角与文件引用 |
| [2](../../apps/main/src/infrastructure/database/version-two.ts)   | `tasks`、`task_steps`、`attempts`                                                                                                  | 单集任务、检查点和执行记录                     |
| [3](../../apps/main/src/infrastructure/database/version-three.ts) | `voice_clones`                                                                                                                     | 克隆音色的本地数据和注册状态                   |
| [4](../../apps/main/src/infrastructure/database/version-four.ts)  | `scripts`、`script_lines`                                                                                                          | 编导稿版本、逐句原文区间和归属                 |
| [5](../../apps/main/src/infrastructure/database/version-five.ts)  | `plans`、`segments`、`masters`、`master_parts`                                                                                     | 录制范围、分段来源、成片与采用的录音           |
| [6](../../apps/main/src/infrastructure/database/version-six.ts)   | `export_jobs`、`exports`                                                                                                           | 保存任务和成功交付的外部副本记录               |

## 从原稿追到成片

1. [整本导入](../../apps/main/src/infrastructure/database/manuscript.ts)保留原文件和提取文本。目录用原文 UTF-16 行首偏移定位。确认时校验目录，按标题和章节分隔线切分原文，写入单集。单集提取按当前版本读取，用户确认排除后新增原稿版本，整本原稿不变。重复确认返回原有剧集 ID。
2. [修改单集原稿](../../apps/main/src/infrastructure/database/workspace.ts)追加 `episode_sources` 版本，切换 `episodes.source_rev` 并清空本集当前制作状态。旧版本仍可追溯。
3. [编导](../../apps/main/src/infrastructure/database/scripts.ts)逐块写入原文区间。最后一块完成时才发布新版。人工校对存入 `episodes.preparation_json`，包括当前台词、上一步撤销内容和已确认的音色版本。
4. [校对](../../apps/main/src/infrastructure/database/review.ts)只改演绎稿。角色归作品，音色跨作品复用。角色和旁白绑定具体的音色版本。更换角色或旁白的音色后，只有该说话人出场的剧集需要重新确认。
5. [录制前](../../apps/main/src/infrastructure/database/production.ts)复核原稿、剧本、校对版本和音色。拆句、手动删除及略过附言均要能对应原始区间。分段录音通过校验并合成后，[发布成片](../../apps/main/src/infrastructure/database/recordings.ts)在同一事务写入来源、切换 `masterId` 并完成任务。

删除作品会归档并取消关联任务，保留共享音色、历史记录及已交付的外部文件。清理任务中心只隐藏已完成项，详见[任务队列](./task-queue.md)。

## 文件与迁移

- [附件管理](../../apps/main/src/infrastructure/database/assets.ts)按内容摘要去重。新文件先写入 `staging/`，再移入 `assets/`，随后在业务事务中登记引用。数据库回滚不会回滚文件系统，不能根据单部作品的删除状态清理共享文件。
- 附件异常先核对索引、文件类型、长度、摘要和读取权限。当前库可隔离异常作品，迁移目标必须通过完整试读才能接管。
- [打开作品库](../../apps/main/src/infrastructure/database/connection.ts)时检查应用标识、版本、表与索引、外键及完整性，拒绝未知库和更高版本。升级前在 `backups/` 保存数据库快照和全部已登记附件，备份失败则不升级。
- 新增版本时同步更新迁移顺序和各版本表数。在事务中执行迁移并复检，保留旧库升级、缺失附件和拒绝异常库的[回归测试](../../apps/main/tests/unit/workspace.test.mjs)。
