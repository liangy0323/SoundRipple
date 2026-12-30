# 后台任务与恢复

单集编导、整集录制和 WAV 导出由[工作区线程](../../apps/main/src/modules/workspace/worker.ts)中的 `StudioQueue` 调度。离开制作台后任务继续运行。选角和台词校对随作品保存，不占用执行位置。退出应用后，未完成的工作按[作品库](./database.md)中的检查点恢复。

## 一次任务如何推进

1. [主进程入口](../../apps/main/src/ipc/modules/workspace.ts)校验指令和来源。编导绑定已保存的原稿和模型配置，录制另行确认清单，导出由系统保存窗口取得目标路径。
2. [入队](../../apps/main/src/infrastructure/database/tasks.ts)用 `operation_id` 识别重复操作。每集同时只允许一个未结束的编导或录制任务。暂停、失败和阻塞仍占用该集的写入权。导出读取固定成片，按目标位置单独互斥。
3. [调度器](../../apps/main/src/modules/studio-tasks/scheduler.ts)分开安排编导、语音生成、下载、合成和导出。同类工作按就绪顺序串行执行，不同资源可并行。某集下载时，另一集可以生成语音。没有可执行任务时停止定时调度。
4. 领取工作、保存检查点和提交结果各用短事务。等待网络期间释放数据库事务。编导结果写回前校验原稿版本、任务轮次和当前状态，旧轮次的迟到结果不能覆盖新稿。
5. [任务快照](../../apps/main/src/infrastructure/database/tasks.ts)汇总 `tasks` 与 `export_jobs` 的 `seq` 作为修订号。[渲染端](../../apps/renderer/src/stores/modules/studio-tasks.ts)忽略旧快照。任务状态变更时同步增加 `seq`，清理完成项只设置隐藏时间。

## 状态与控制

| 状态                | 含义                         | 可采取的操作                               |
| ------------------- | ---------------------------- | ------------------------------------------ |
| `queued`、`running` | 等待资源或正在执行           | 编导和录制可暂停或取消。导出可取消         |
| `stopping`          | 正在处理暂停或取消           | 等待当前步骤结算，重复指令无效             |
| `paused`            | 已保存进度                   | 编导手动继续。录制先核对剩余范围           |
| `failed`            | 当前步骤出错                 | 查看原因，按任务类型恢复或取消             |
| `blocked`           | 输入、音色或付费结果需要核对 | 解决阻塞原因后再继续，不能直接发起新的录制 |
| `done`、`cancelled` | 已完成或取消                 | 旧控制指令不再生效。取消项不再展示         |

## 为什么录制要重新确认

[录制预览](../../apps/main/src/modules/workspace/preview.ts)从作品库重建分段和音色。已完成的连续前段按原边界校验输入和录音文件。后文变短时，匹配的前段仍可复用。从第一个不匹配的片段起重新分段。确认时再次核对当前会话、版本、范围和风险提示。允许新录的段号和摘要只存在当前进程内，暂停或退出会收回授权。

[逐段执行](../../apps/main/src/modules/studio-tasks/recording.ts)在发送前登记尝试，收到回执后单独保存。用户在生成中暂停或取消时，先结算已发出的请求。只有音频文件在本地校验通过，才计入完成段数。

再次打开清单时，[录音来源判断](../../apps/main/src/infrastructure/database/recordings.ts)按相同输入检查最近一次请求。

| 已有结果                     | 下一步                                 |
| ---------------------------- | -------------------------------------- |
| 本地录音完整                 | 复用该段                               |
| 文件缺失但回执仍可用         | 沿用原尝试下载                         |
| 上次结果不明或音频已无法取回 | 先核对用量。重新录制需确认重复计费风险 |
| 全部分段就绪                 | 按原文顺序合成并发布成片               |

## 异常定位

- **方舟录制报错**。先看制作台的台词范围、中文原因、HTTP 状态、错误码和请求 ID。任务中心沿用相同解释。主进程将可用的诊断字段保存到 `task_steps.checkpoint_json` 的 `recording.diagnostic`，不保存错误正文。已有任务缺少这些字段时，无法补查历史错误码。
- **输入文本审核**。仅生成阶段明确的输入文本审核码提供返回编导入口。用户点击后先按任务和轮次取消受阻任务，收到回执后按原文顺序复核这一段。版权、音频、输出和网络错误不走此入口。改稿后重新生成制作清单，分段、内容、音色和账户等匹配的有效片段可复用，不自动重录。
- **按任务查日志**。[开发日志](../standards/engineering.md#开发日志)开启时，在 `.log/YYYY-MM-DD.jsonl` 按 `scope=recording`、`taskId` 和 `segment`（从 1 开始）筛选。事件 `generate-failed` 对应生成，`download-failed` 对应下载。`reasonCode` 是本地恢复原因，`state` 是失败类别，`statusCode`、`errorCode`、`requestId` 仅在有值时记录。用[方舟错误码表](https://docs.volcengine.com/docs/ark/error-codes?lang=zh)核对具体子码。请求 ID 只供排查，不代表成功回执或扣费结论。
- **编导中断**。检查 `task_steps.checkpoint_json` 和任务原因。重启后排队中或执行中的真实编导任务暂停，手动继续从未完成的片段开始。重发该片段可能再次计费。
- **录制结果不明**。恢复时仍处于发送中的付费尝试标为 `unknown`，保留证据，不自动重发。下载中断先检查已落盘但尚未登记的文件。恢复到需要新录的段时必须重新确认。
- **导出中断**。[导出任务](../../apps/main/src/infrastructure/database/exports.ts)的写入目标仅在本次运行中授权。重启时未完成的导出标为 `EXPORT_INTERRUPTED`。先检查原位置，再通过保存窗口重新选址。
- **同一集无法重新提交**。核对该集是否已有暂停、失败或阻塞任务。恢复原任务或取消后再提交，避免直接删除任务记录而丢失检查点和回执。

相关测试覆盖[编导恢复](../../apps/main/tests/unit/director-queue.test.mjs)、[录制与回执](../../apps/main/tests/unit/recording-queue.test.mjs)、[导出保护](../../apps/main/tests/unit/wav-export.test.mjs)和[页面恢复](../../apps/renderer/tests/unit/studio-recovery.test.ts)。
