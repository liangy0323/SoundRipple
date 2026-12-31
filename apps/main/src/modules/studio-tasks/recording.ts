import type { DatabaseSync } from 'node:sqlite';
import type { StudioTask } from '@soundripple/shared';
import type { RecordingProvider } from '@/types';
import {
  attachRecording,
  expectRecording,
  publishMaster,
  recordFailure,
  recordingScope,
  settle,
  storeReceipt,
  takeRecording,
  transaction,
  verifyRecordedParts,
} from '@/infrastructure/database';
import { mergeRecordings, stageRecording } from '@/infrastructure/audio';
import { RecordingFailure } from '../production/failure';

// 只有确定未提交的配置错误才能排除计费风险。写回执失败也视为结果未知。
const reasonOf = (error: unknown, work?: ReturnType<typeof takeRecording>): string => {
  const reason = error instanceof Error ? error.message : '';
  if (
    ['VOICE_CHANGED', 'SOURCE_CHANGED', 'RECORDING_INTERRUPTED', 'RECORDING_AUTH', 'RECORDING_CONFIG'].includes(reason)
  )
    return reason;
  if (work?.action === 'generate' || reason === 'RECEIPT_UNKNOWN') return 'RECEIPT_UNKNOWN';
  if (['RECORDING_EXPIRED', 'RECORDING_DOWNLOAD'].includes(reason)) return reason;
  return 'RECORDING_MEDIA';
};

/**
 * 一次只执行一个可结算步骤。生成、下载和合成分别让出资源，不跨网络持有事务。
 * 在途的付费请求等到回执落库才暂停或取消。强退后由启动恢复将未结算的请求标成未知。
 */
export const runRecording = async (
  db: DatabaseSync,
  task: StudioTask,
  root: string,
  record: RecordingProvider,
  allowed: Map<number, string> | undefined,
  signal: AbortSignal,
  notify: () => void
): Promise<void> => {
  let work: ReturnType<typeof takeRecording> | undefined;
  const state = () => db.prepare('SELECT status,stop_action FROM tasks WHERE id=? AND run_no=?').get(task.id, task.run);
  const current = () => state()?.status === 'running';
  const advance = () => {
    if (!current()) return;
    try {
      recordingScope(db, task);
      settle(db, task.id, 'queued');
    } catch {
      settle(db, task.id, 'blocked', 'VOICE_CHANGED');
    }
  };
  try {
    if (task.recording?.phase === 'waiting') verifyRecordedParts(db, root, task.id);
    work = transaction(db, () => takeRecording(db, task, allowed));
    const step = work;
    if (step.action === 'merge') {
      const file = await mergeRecordings(db, root, step.assets, signal);
      if (!signal.aborted && current())
        transaction(db, () => publishMaster(db, task, file.publish(db), file.durationMs, root));
      return;
    }
    const context = { taskId: task.id, ordinal: step.step - 1 };
    if (step.action === 'generate') {
      allowed?.delete(step.step);
      notify();
      const { scope, text, references } = step;
      const result = await record({ ...context, action: 'generate', scope, text, references }, signal);
      if (signal.aborted) return;
      if (!('receipt' in result)) throw new Error('RECEIPT_UNKNOWN');
      transaction(db, () => {
        storeReceipt(db, task.id, step.attempt, result);
        advance();
      });
      return;
    }
    const result = await record({ ...context, action: 'download', scope: step.scope, receipt: step.receipt }, signal);
    if (signal.aborted || !current()) return;
    if (!('audio' in result)) throw new Error('RECORDING_DOWNLOAD');
    expectRecording(db, task.id, step.step, result.audio, result.subtitles);
    const file = stageRecording(root, result.audio);
    transaction(db, () => {
      attachRecording(db, task.id, step.attempt, step.step, file.publish(db));
      advance();
    });
  } catch (error) {
    if (signal.aborted) return;
    const reason = reasonOf(error, work);
    transaction(db, () => {
      if (work && work.action !== 'merge')
        recordFailure(
          db,
          work.attempt,
          reason,
          task.id,
          error instanceof RecordingFailure ? error.diagnostic : undefined
        );
      const row = state();
      if (row?.status === 'stopping' && row.stop_action === 'cancel' && reason !== 'RECEIPT_UNKNOWN') return;
      if (!current() && row?.status !== 'stopping') return;
      const blocked = ['RECEIPT_UNKNOWN', 'VOICE_CHANGED', 'SOURCE_CHANGED', 'RECORDING_EXPIRED'].includes(reason);
      settle(db, task.id, reason === 'RECORDING_INTERRUPTED' ? 'paused' : blocked ? 'blocked' : 'failed', reason);
    });
  }
};
