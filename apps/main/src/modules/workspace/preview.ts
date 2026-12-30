import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ProductionPreview, ProductionTarget, TaskStart } from '@soundripple/shared';
import type { RecordingPart } from '@/types';
import {
  dispatchDigest,
  readProductionInput,
  recordingSource,
  saveRecordingPlan,
  transaction,
} from '@/infrastructure/database';
import { compileProduction, ProductionError } from '@/modules/production';

// 会话更换后旧窗口不能凭上一次的清单授权发出新请求。
const session = randomUUID();
const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const output = { model: 'doubao-seed-audio-1-5-261128', format: 'wav', sampleRate: 48000 };
const profile = { ...output, pricePerMinute: 1 };

// 每次确认前都从本地库重建，窗口不提供段落、语音引用或请求体。
const prepare = (
  db: DatabaseSync,
  target: ProductionTarget,
  scope: string,
  systemIds: readonly string[],
  root: string
) => {
  const previous = db
    .prepare(
      `SELECT t.id,t.status,t.seq FROM tasks t JOIN plans p ON p.task_id=t.id
    WHERE episode_id=? ORDER BY t.rowid DESC LIMIT 1`
    )
    .get(target.episodeId);
  const taskId =
    previous && ['paused', 'failed', 'blocked'].includes(String(previous.status)) ? String(previous.id) : undefined;
  const { lines, cast } = readProductionInput(db, target, scope, systemIds, taskId);
  const roles = new Map(cast.map((role) => [role.id, role.version]));
  // 后文缩短时，避免重新装段把已录完的前文合入新请求。只锁定连续且输入完全一致的前缀。
  const completed = previous
    ? db
        .prepare(
          'SELECT first_line,last_line,input_key FROM segments WHERE task_id=? AND asset_id IS NOT NULL ORDER BY step_no'
        )
        .all(previous.id)
    : [];
  const fixed = new Set<number>();
  let next = 1;
  for (const row of completed) {
    if (row.first_line !== next || Number(row.last_line) > lines.length) break;
    fixed.add(Number(row.last_line));
    next = Number(row.last_line) + 1;
  }
  const build = (): RecordingPart[] =>
    compileProduction(lines, cast, fixed).map((part, index) => {
      const versions = Object.keys(part.slots).map((id) => [id, roles.get(id)]);
      const key = digest([target.episodeId, index, scope, output, part.text, part.references, part.slots, versions]);
      return { ...part, key, ...recordingSource(db, root, key) };
    });
  let parts = build();
  let index = 0;
  for (const end of fixed) {
    const part = parts[index];
    if (part?.end !== end || part.key !== completed[index].input_key || part.action !== 'reuse') {
      for (const boundary of fixed) if (boundary >= end) fixed.delete(boundary);
      parts = build();
      break;
    }
    index++;
  }
  const risks = parts.flatMap(({ risk }, index) => (risk ? ['第' + (index + 1) + '段' + risk] : []));
  const warning = risks.length ? risks.join('，') + '。请先在方舟核对用量，重新录制可能重复计费。' : undefined;
  const revisions = [target.id, target.episodeId, target.sourceRev, target.scriptRev, target.reviewRev];
  const token = digest([session, previous, revisions, scope, profile, cast, parts]);
  return { lines, cast, parts, taskId, warning, token };
};

/**
 * 只返回公开角色、台词和段落范围，不向页面传递云端地址、凭据或收费权限。
 */
export const previewProduction = (
  db: DatabaseSync,
  target: ProductionTarget,
  scope: string,
  systemIds: readonly string[],
  root = ''
): ProductionPreview => {
  try {
    const { lines, cast, parts, taskId, warning, token } = prepare(db, target, scope, systemIds, root);
    return {
      lines,
      taskId,
      warning,
      token: scope ? token : undefined,
      cast: cast.map(({ id, name, voiceId, voiceName, source }) => ({ id, name, voiceId, voiceName, source })),
      segments: parts.map(({ start, end, slots, longLine, action }) => ({ start, end, slots, longLine, action })),
      pricePerMinute: profile.pricePerMinute,
    };
  } catch (error) {
    if (error instanceof ProductionError) return { line: error.line, message: error.message };
    throw error;
  }
};

/**
 * 提交只接受当前会话内一致的清单。重放同一操作不再发放新许可。
 * 文件核验不占用写事务，工作区线程串行提交替代旧任务、不可变方案和新任务。
 */
export const confirmProduction = (
  db: DatabaseSync,
  root: string,
  input: TaskStart,
  scope: string,
  systemIds: readonly string[]
): { id: string; allowed: Map<number, string> } | undefined => {
  const { recording, dramaId: id, episodeId, sourceRev } = input;
  if (!scope || input.mode !== 'record' || input.lines || input.director || recording?.confirmed !== true)
    throw new Error('请先核对录制清单');
  const replay = db
    .prepare('SELECT t.episode_id,p.digest FROM tasks t LEFT JOIN plans p ON p.task_id=t.id WHERE operation_id=?')
    .get(input.operationId);
  if (replay) {
    if (replay.episode_id !== episodeId || replay.digest !== recording.token) throw new Error('操作编号冲突');
    return;
  }
  const target = { id, episodeId, sourceRev, scriptRev: recording.scriptRev, reviewRev: recording.reviewRev };
  const { cast, parts, token, taskId, warning } = prepare(db, target, scope, systemIds, root);
  if (token !== recording.token || (warning && recording.acceptRisk !== true))
    throw new Error('请重新核对录制范围及费用');
  const allowed = new Map<number, string>();
  parts.forEach((part, index) => {
    if (part.action === 'record') allowed.set(index + 2, dispatchDigest(scope, part));
  });
  const saved = transaction(db, () =>
    saveRecordingPlan(db, input, scope, JSON.stringify(profile), cast, parts, taskId)
  );
  return { id: saved, allowed };
};
