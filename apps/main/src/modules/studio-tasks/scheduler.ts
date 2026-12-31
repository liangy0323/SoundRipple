import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { LineRange, TaskSnapshot, StudioTask, TaskStart, TaskControl, TaskTarget } from '@soundripple/shared';
import type { DirectorRunner, MasterExport, RecordingProvider } from '@/types';
import { DIRECTOR_ERRORS } from '@/constants';
import { confirmProduction } from '../workspace/preview';
import { runRecording } from './recording';
import { exportWave } from '@/infrastructure/audio';
import {
  appendScriptBlock,
  completeExport,
  enqueueExport,
  directorBlock,
  transaction,
  castVersions,
  control,
  enqueue,
  readResult,
  recover,
  recoverDownloads,
  settle,
  snapshot,
} from '@/infrastructure/database';
import { parseParagraphs } from './executor';

// 同一队列按当前步骤领取资源。某集在下载时，另一集可开始生成。
const lane = (task: StudioTask): string => {
  const phase = task.recording?.phase;
  return phase === 'download' || phase === 'merging' ? phase : task.mode;
};

/**
 * 领取、检查点、最终提交分别占用短事务。编导等待网络期间不轮询或持有数据库事务。
 */
export class StudioQueue {
  private timer?: ReturnType<typeof setTimeout>;
  private active?: { id: string; run: number; controller: AbortController };
  private readonly authorized = new Map<string, Map<number, string>>();
  private readonly jobs = new Map<string, { controller: AbortController; lane: string }>();
  private readonly deliveries = new Map<string, MasterExport>();
  private writing?: Promise<void>;

  constructor(
    private readonly db: DatabaseSync,
    private readonly emit: (state: TaskSnapshot) => void,
    private readonly interval = 160,
    private readonly direct?: DirectorRunner,
    private readonly production?: { root: string; record: RecordingProvider }
  ) {
    if (production) recoverDownloads(db, production.root);
    transaction(db, () => recover(db));
    this.sync();
  }

  request(action: string, data: unknown, scope?: string, systemIds?: readonly string[]): TaskSnapshot | LineRange[] {
    if (action === 'result') return readResult(this.db, data as TaskTarget);
    if (action === 'list') return snapshot(this.db);
    if (action === 'start' && (data as TaskStart)?.recording) {
      if (!this.production || !scope || !systemIds) throw new Error('请先配置语音服务');
      const approval = confirmProduction(this.db, this.production.root, data as TaskStart, scope, systemIds);
      if (approval) this.authorized.set(approval.id, approval.allowed);
      return this.sync();
    }
    transaction(this.db, () => {
      if (action === 'start') enqueue(this.db, data as TaskStart, scope);
      else if (action === 'control') control(this.db, data as TaskControl);
      else if (action === 'clear') {
        const now = Date.now();
        this.db.prepare("UPDATE tasks SET hidden_at=?, seq=seq+1 WHERE status='done' AND hidden_at IS NULL").run(now);
        this.db
          .prepare("UPDATE export_jobs SET hidden_at=?, seq=seq+1 WHERE status='done' AND hidden_at IS NULL")
          .run(now);
      } else throw new Error('不支持的任务操作');
    });
    return this.sync();
  }

  /**
   * 只接收主进程保存窗口确认的外部位置。普通任务接口无权指定路径。
   */
  exportMaster(masterId: string, target: string, withLrc = false): TaskSnapshot {
    if (!this.production) throw new Error('EXPORT_SOURCE');
    const file = enqueueExport(this.db, this.production.root, masterId, target, withLrc);
    this.deliveries.set(file.id, file);
    return this.sync();
  }

  /**
   * 退出或切换目录前收回写入权限，等待导出释放文件句柄。
   */
  close(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.active?.controller.abort();
    this.active = undefined;
    this.authorized.clear();
    this.deliveries.clear();
    for (const job of this.jobs.values()) job.controller.abort();
    this.jobs.clear();
    transaction(this.db, () => recover(this.db));
    return this.writing ?? Promise.resolve();
  }

  /**
   * 任务控制和归档立即刷新，空队列不轮询。
   */
  sync(): TaskSnapshot {
    const state = snapshot(this.db);
    const active = new Set(
      state.tasks.filter((task) => task.status === 'running' || task.status === 'queued').map((task) => task.id)
    );
    for (const id of this.authorized.keys()) if (!active.has(id)) this.authorized.delete(id);
    for (const id of this.deliveries.keys()) if (!active.has(id)) this.deliveries.delete(id);
    for (const [id, job] of this.jobs) {
      if (!active.has(id) && job.lane !== 'record') {
        job.controller.abort();
        // 取消导出后等文件句柄释放完毕，再允许下一份成品占用写盘通道。
        if (job.lane !== 'export') this.jobs.delete(id);
      }
    }
    if (
      this.active &&
      !state.tasks.some(
        (task) => task.id === this.active?.id && task.run === this.active.run && task.status === 'running'
      )
    ) {
      this.active.controller.abort();
      this.active = undefined;
    }
    this.emit(state);
    const occupied = new Set([...this.jobs.values()].map((job) => job.lane));
    if (this.active) occupied.add('prepare');
    if (
      !this.timer &&
      state.tasks.some(
        (task) =>
          (task.status === 'stopping' && !this.jobs.has(task.id)) ||
          (!occupied.has(lane(task)) && ['running', 'queued'].includes(task.status))
      )
    ) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.tick();
      }, this.interval);
    }
    return state;
  }

  /**
   * 同资源先进先出。停止结算期间保持互斥。
   */
  tick(): void {
    const occupied = new Set([...this.jobs.values()].map((job) => job.lane));
    for (const task of snapshot(this.db).tasks) {
      if (task.status === 'running' || task.status === 'stopping') {
        occupied.add(lane(task));
        if (this.jobs.has(task.id)) continue;
        try {
          if (task.status === 'stopping')
            transaction(this.db, () => {
              const action = this.db
                .prepare("SELECT stop_action FROM tasks WHERE id=? AND run_no=? AND status='stopping'")
                .get(task.id, task.run)?.stop_action;
              if (action) settle(this.db, task.id, action === 'pause' ? 'paused' : 'cancelled');
            });
          else if (task.mode === 'export') this.writing = this.executeExport(task.id);
          else if (task.recording) void this.executeRecording(task);
          else if (task.directed) {
            if (!this.active && this.valid(task)) void this.analyze(task);
          } else this.advance(task);
        } catch {
          transaction(this.db, () => settle(this.db, task.id, 'failed', 'LOCAL_PROCESSING_FAILED'));
        }
      }
    }
    for (const task of snapshot(this.db).tasks) {
      if (task.status !== 'queued' || occupied.has(lane(task))) continue;
      occupied.add(lane(task));
      if (task.mode === 'export') {
        this.db
          .prepare("UPDATE export_jobs SET status='running',seq=seq+1 WHERE id=? AND status='queued'")
          .run(task.id);
        continue;
      }
      transaction(this.db, () => {
        if (!task.recording && !this.valid(task)) return;
        const now = Date.now();
        this.db
          .prepare("UPDATE tasks SET status='running',seq=seq+1,reason=NULL,updated_at=? WHERE id=?")
          .run(now, task.id);
        this.db.prepare("UPDATE task_steps SET state='running' WHERE task_id=? AND step_no=1").run(task.id);
        if (task.recording) return;
        this.db
          .prepare(
            `INSERT INTO attempts(id,task_id,step_no,attempt_no,state,created_at,updated_at)
          SELECT ?,?,1,count(*)+1,'sending',?,? FROM attempts WHERE task_id=?`
          )
          .run(randomUUID(), task.id, now, now, task.id);
      });
    }
    this.sync();
  }

  // 同时只写一份成品。每隔一段时间报告真实写盘进度，小文件直接给出完成结果。
  private async executeExport(id: string): Promise<void> {
    const controller = new AbortController();
    const { signal } = controller;
    this.jobs.set(id, { controller, lane: 'export' });
    try {
      const file = this.deliveries.get(id);
      if (!file) throw new Error('EXPORT_INTERRUPTED');
      let reported = Date.now();
      const progress = (percent: number): void => {
        if (signal.aborted || Date.now() - reported < 150) return;
        reported = Date.now();
        this.db.prepare("UPDATE export_jobs SET progress=?,seq=seq+1 WHERE id=? AND status='running'").run(percent, id);
        this.emit(snapshot(this.db));
      };
      await exportWave({ ...file, signal, progress });
      completeExport(this.db, id, file.target);
    } catch (error) {
      if (signal.aborted) return;
      const reason =
        error instanceof Error && /^EXPORT_(EXISTS|ACCESS|SOURCE|SPACE|INTERRUPTED)$/.test(error.message)
          ? error.message
          : 'EXPORT_FAILED';
      this.db
        .prepare("UPDATE export_jobs SET status='failed',reason=?,seq=seq+1 WHERE id=? AND status='running'")
        .run(reason, id);
    } finally {
      if (this.jobs.delete(id)) this.sync();
    }
  }

  private async executeRecording(task: StudioTask): Promise<void> {
    const controller = new AbortController();
    this.jobs.set(task.id, { controller, lane: lane(task) });
    try {
      if (!this.production) throw new Error('RECORDING_CONFIG');
      await runRecording(
        this.db,
        task,
        this.production.root,
        this.production.record,
        this.authorized.get(task.id),
        controller.signal,
        () => this.emit(snapshot(this.db))
      );
    } catch {
      if (!controller.signal.aborted)
        transaction(this.db, () => settle(this.db, task.id, 'blocked', 'RECEIPT_UNKNOWN'));
    } finally {
      if (!controller.signal.aborted) {
        this.jobs.delete(task.id);
        this.sync();
      }
    }
  }

  // 只接收这次领取的返回值。暂停、取消、归档、退出均先撤销写入权，再释放资源。
  private async analyze(task: StudioTask): Promise<void> {
    const controller = new AbortController();
    this.active = { id: task.id, run: task.run, controller };
    try {
      if (!this.direct) throw new Error('DIRECTOR_CONFIG');
      const { input, scope } = directorBlock(this.db, task);
      // 两路标注各自完成时更新当前段的状态，只有整段校验通过才推进原稿位置。
      const result = await this.direct(input, scope, controller.signal, (activity) => {
        if (controller.signal.aborted || this.active?.controller !== controller) return;
        const updated = transaction(this.db, () => {
          const changed = this.db
            .prepare("UPDATE tasks SET seq=seq+1 WHERE id=? AND run_no=? AND status='running'")
            .run(task.id, task.run);
          if (!changed.changes) return false;
          this.db
            .prepare(
              "UPDATE task_steps SET checkpoint_json=json_set(coalesce(checkpoint_json,'{}'),'$.activity',json(?)) WHERE task_id=? AND step_no=1"
            )
            .run(JSON.stringify(activity), task.id);
          return true;
        });
        if (updated) this.emit(snapshot(this.db));
      });
      if (controller.signal.aborted) return;
      transaction(this.db, () => {
        if (!this.valid(task)) return;
        if (appendScriptBlock(this.db, task, result)) settle(this.db, task.id, 'done');
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      const reason =
        error instanceof Error && DIRECTOR_ERRORS.has(error.message) ? error.message : 'LOCAL_PROCESSING_FAILED';
      transaction(this.db, () => {
        if (this.valid(task)) settle(this.db, task.id, reason === 'DIRECTOR_CHANGED' ? 'blocked' : 'failed', reason);
      });
    } finally {
      if (!controller.signal.aborted) {
        this.active = undefined;
        this.sync();
      }
    }
  }

  private valid(task: StudioTask): boolean {
    const row = this.db
      .prepare(
        `SELECT e.source_rev,t.input_json FROM tasks t JOIN episodes e ON e.id=t.episode_id
      JOIN dramas d ON d.id=e.drama_id WHERE t.id=? AND t.run_no=? AND d.archived_at IS NULL AND t.status IN ('queued','running')`
      )
      .get(task.id, task.run);
    if (!row) return false;
    const input = JSON.parse(String(row.input_json));
    let issue: string | undefined;
    if (row.source_rev !== task.sourceRev) issue = 'SOURCE_CHANGED';
    else if (
      this.db
        .prepare("SELECT 1 FROM attempts WHERE task_id=? AND charge_key IS NOT NULL AND state IN ('sending','unknown')")
        .get(task.id)
    )
      issue = 'RECEIPT_UNKNOWN';
    else if (task.mode === 'record' && input.voices !== castVersions(this.db, task.dramaId, input.lines))
      issue = 'VOICE_CHANGED';
    if (issue) settle(this.db, task.id, 'blocked', issue);
    return !issue;
  }

  private advance(task: StudioTask): void {
    const row = this.db
      .prepare(
        `SELECT s.body,st.checkpoint_json,t.input_json FROM tasks t JOIN task_steps st ON st.task_id=t.id
      JOIN episode_sources s ON s.episode_id=t.episode_id AND s.rev=t.input_version
      WHERE t.id=? AND t.run_no=? AND t.status='running'`
      )
      .get(task.id, task.run);
    if (!row) return;
    const prior = JSON.parse(String(row.checkpoint_json ?? '{}'));
    const ranges: LineRange[] = prior.ranges ?? [];
    const text = String(row.body);
    let progress = Math.min(100, task.progress + 4);
    let offset: number = prior.offset ?? 0;
    let lineCount: number;
    if (task.mode === 'prepare') {
      const target = Math.ceil((text.length * progress) / 100);
      if (target > offset) {
        let end = target;
        while (end < text.length && text[end] !== '\r' && text[end] !== '\n') end++;
        const people = new Map([['旁白', '@narrator']]);
        for (const role of this.db
          .prepare('SELECT id,name FROM characters WHERE drama_id=? AND archived_at IS NULL')
          .all(task.dramaId))
          people.set(String(role.name), String(role.id));
        for (const line of parseParagraphs(text.slice(offset, end), offset, people)) ranges.push(line);
        offset = end;
      }
      progress = Math.min(100, Math.floor((100 * offset) / text.length));
      lineCount = ranges.length;
    } else lineCount = Math.floor((JSON.parse(String(row.input_json)).lines.length * progress) / 100);
    const checkpoint = JSON.stringify({ progress, offset, lineCount, ranges: progress === 100 ? undefined : ranges });
    transaction(this.db, () => {
      if (!this.valid(task)) return;
      this.db.prepare('UPDATE task_steps SET checkpoint_json=? WHERE task_id=?').run(checkpoint, task.id);
      if (progress === 100) {
        if (task.mode === 'prepare')
          this.db
            .prepare('UPDATE episodes SET preparation_json=? WHERE id=? AND source_rev=?')
            .run(JSON.stringify({ lines: ranges }), task.episodeId, task.sourceRev);
        else
          this.db
            .prepare(
              "UPDATE episodes SET preparation_json=json_set(preparation_json,'$.demoDone',1) WHERE id=? AND source_rev=?"
            )
            .run(task.episodeId, task.sourceRev);
        settle(this.db, task.id, 'done');
      } else this.db.prepare('UPDATE tasks SET seq=seq+1,updated_at=? WHERE id=?').run(Date.now(), task.id);
    });
  }
}
