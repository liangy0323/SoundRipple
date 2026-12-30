import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { LineRange, TaskSnapshot, StudioTask, TaskStart, TaskControl, TaskTarget } from '@soundripple/shared';
import {
  transaction,
  castVersions,
  control,
  enqueue,
  readResult,
  recover,
  settle,
  snapshot,
} from '@/infrastructure/database';
import { parseParagraphs } from './executor';

/**
 * 只处理本地步骤。领取、检查点、最终提交分别占用短事务。
 */
export class StudioQueue {
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly db: DatabaseSync,
    private readonly emit: (state: TaskSnapshot) => void,
    private readonly interval = 160
  ) {
    transaction(db, () => recover(db));
    this.sync();
  }

  request(action: string, data: unknown): TaskSnapshot | LineRange[] {
    if (action === 'result') return readResult(this.db, data as TaskTarget);
    if (action === 'list') return snapshot(this.db);
    transaction(this.db, () => {
      if (action === 'start') enqueue(this.db, data as TaskStart);
      else if (action === 'control') control(this.db, data as TaskControl);
      else if (action === 'clear')
        this.db
          .prepare("UPDATE tasks SET hidden_at=?, seq=seq+1 WHERE status='done' AND hidden_at IS NULL")
          .run(Date.now());
      else throw new Error('不支持的任务操作');
    });
    return this.sync();
  }

  /**
   * 停止调度，正在执行的安全本地步骤下次打开时从检查点恢复。
   */
  close(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    transaction(this.db, () => recover(this.db));
  }

  /**
   * 任务控制和归档立即刷新，空队列不轮询。
   */
  sync(): TaskSnapshot {
    const state = snapshot(this.db);
    this.emit(state);
    if (!this.timer && state.tasks.some((task) => ['running', 'queued', 'stopping'].includes(task.status))) {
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
    const occupied = new Set<string>();
    for (const task of snapshot(this.db).tasks) {
      if (task.status === 'running' || task.status === 'stopping') {
        occupied.add(task.mode);
        try {
          if (task.status === 'stopping')
            transaction(this.db, () => {
              const action = this.db
                .prepare("SELECT stop_action FROM tasks WHERE id=? AND run_no=? AND status='stopping'")
                .get(task.id, task.run)?.stop_action;
              if (action) settle(this.db, task.id, action === 'pause' ? 'paused' : 'cancelled');
            });
          else this.advance(task);
        } catch {
          transaction(this.db, () => settle(this.db, task.id, 'failed', 'LOCAL_PROCESSING_FAILED'));
        }
      }
    }
    for (const task of snapshot(this.db).tasks) {
      if (task.status !== 'queued' || occupied.has(task.mode)) continue;
      occupied.add(task.mode);
      transaction(this.db, () => {
        if (!this.valid(task)) return;
        const now = Date.now();
        this.db
          .prepare("UPDATE tasks SET status='running',seq=seq+1,reason=NULL,updated_at=? WHERE id=?")
          .run(now, task.id);
        this.db.prepare("UPDATE task_steps SET state='running' WHERE task_id=?").run(task.id);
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
