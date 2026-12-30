import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CloneCommand, CloneResult, WorkspaceFile } from '@soundripple/shared';
import type { ArkCommand, ArkReply, CloneRecord, RecordingConnection, SecretCodec, StoredClone } from '@/types';
import type { WorkspaceManager } from '../workspace/manager';
import type { SettingsService } from '../settings/service';
import { SettingsError } from '../settings/validation';
import { trialPrompt } from './ark';

const profile = z.object({
  name: z.string().trim().min(1).max(30),
  age: z.string().max(32),
  gender: z.string().max(32),
  style: z.string().max(120),
  avatar: z
    .string()
    .max(180000)
    .regex(/^data:image\/webp;base64,[\w+/=]+$/)
    .optional(),
});
const sample = z
  .object({ type: z.enum(['audio/mpeg', 'audio/wav']), bytes: z.instanceof(ArrayBuffer) })
  .refine((file) => {
    if (file.bytes.byteLength > 15_000_000 || file.bytes.byteLength < 44) return false;
    const b = Buffer.from(file.bytes);
    return file.type === 'audio/wav'
      ? b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE'
      : b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 255 && (b[1] & 230) === 226);
  });
const id = z.string().regex(/^clone:[a-f0-9-]{36}$/);
const schema = z.union([
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('register'), profile, sample, consent: z.literal(true) }),
  z.object({ action: z.literal('edit'), id, profile }),
  z.object({ action: z.literal('check'), id, automatic: z.boolean().optional() }),
  z.object({ action: z.enum(['download', 'reconcile']), id }),
  z.object({
    action: z.literal('generate'),
    id,
    line: z.string().trim().min(1).max(10000),
    confirmed: z.literal(true),
  }),
  z.object({ action: z.literal('accept'), id, line: z.string().trim().min(1).max(10000), confirmed: z.literal(true) }),
  z.object({ action: z.literal('remove'), id, confirmed: z.literal(true) }),
]);

/** 只有明确的注册和生成命令可以创建远程资源。查询、恢复及保存都不重放 POST。 */
export class CloneService {
  private active = false;
  private currentId?: string;

  constructor(
    private workspace: WorkspaceManager,
    private settings: SettingsService,
    private codec: SecretCodec,
    private send: (command: ArkCommand, connection: RecordingConnection) => Promise<ArkReply>
  ) {}

  private async records(): Promise<StoredClone[]> {
    return (await this.workspace.clone({ op: 'list' })) as StoredClone[];
  }

  private async list(): Promise<CloneResult> {
    const scope = this.settings.voiceScope();
    return {
      items: (await this.records()).map(({ record: r, references }) => ({
        ...r.profile,
        id: r.id,
        stage: r.stage,
        line: r.line,
        durationMs: r.durationMs,
        references,
        sameAccount: scope === r.scope,
        available: scope === r.scope && r.stage === 'saved',
        busy: this.active && this.currentId === r.id,
      })),
    };
  }

  private async write(record: CloneRecord, source?: WorkspaceFile, trial?: WorkspaceFile): Promise<void> {
    await this.workspace.clone({ op: 'write', record, source, sample: trial });
  }

  async media(key: string, kind: 'source' | 'sample'): Promise<WorkspaceFile> {
    if (!id.safeParse(key).success || !['sample', 'source'].includes(kind)) throw new SettingsError('录音标识无效。');
    return (await this.workspace.clone({ op: 'read', id: key, kind })) as WorkspaceFile;
  }

  async run(raw: unknown): Promise<CloneResult> {
    const input = schema.safeParse(raw);
    if (!input.success) throw new SettingsError('请检查音色资料、录音格式及授权。');
    if (input.data.action === 'list') return this.list();
    if (this.active) return { ...(await this.list()), error: '正在处理另一项音色操作，请稍后再试。' };
    this.active = true;
    let error: string | undefined;
    try {
      const command = input.data;
      await this.workspace.whileCloning(() => this.execute(command));
    } catch (reason) {
      error = reason instanceof SettingsError ? reason.message : '操作未完成，请刷新状态并检查本地存储。';
    } finally {
      this.active = false;
    }
    const key = this.currentId;
    this.currentId = undefined;
    return { ...(await this.list()), id: key, error };
  }

  private async execute(input: Exclude<CloneCommand, { action: 'list' }>): Promise<void> {
    let record: CloneRecord;
    if (input.action === 'register') {
      const scope = this.settings.voiceScope();
      if (!scope) throw new SettingsError('请先在设置 → 语音服务中配置方舟 API Key。');
      const uuid = randomUUID();
      record = {
        id: 'clone:' + uuid,
        scope,
        profile: input.profile,
        filename: uuid + (input.sample.type === 'audio/wav' ? '.wav' : '.mp3'),
        consentAt: Date.now(),
        stage: 'registering',
        line: '',
        attempts: [],
      };
    } else {
      const entry = (await this.records()).find((item) => item.record.id === input.id);
      if (!entry) throw new SettingsError('找不到该音色。');
      record = entry.record;
      if (input.action === 'remove' && entry.references.length)
        throw new SettingsError('该音色仍被作品引用，请先更换配音。');
    }
    const r = record;
    this.currentId = r.id;
    if (input.action === 'edit' && r.stage === 'saved') {
      r.profile = input.profile;
      await this.write(r);
      return;
    }
    if (input.action === 'remove' && (r.stage === 'removed' || (!r.fileId && r.stage === 'failed'))) {
      await this.workspace.clone({ op: 'delete', id: r.id });
      return;
    }
    // 只有用户主动核对才能将文件重新关联到更换后的凭据。
    const manualCheck = input.action === 'check' && !input.automatic;
    if (input.action === 'check' && input.automatic && !['registering', 'processing'].includes(r.stage)) return;
    if (r.scope !== this.settings.voiceScope() && !manualCheck)
      throw new SettingsError('方舟凭据已变更，请先在原项目核对文件。');
    // 保存只验收已经下载的试听。重复点击或回执丢失时，不再写版本或连接方舟。
    if (input.action === 'accept') {
      if (input.line !== r.line || (r.stage !== 'trial' && r.stage !== 'saved'))
        throw new SettingsError('试听已变化，请重新打开音色，确认当前试听后再保存。');
      if (r.stage === 'saved') return;
      r.stage = 'saved';
      await this.write(r);
      return;
    }
    if (input.action === 'reconcile' && r.stage === 'generating') {
      r.stage = 'ready';
      await this.write(r);
      return;
    }
    const connection = await this.settings.recordingConnection();
    if (connection.accountScope !== r.scope && !manualCheck) throw new SettingsError('语音配置已变化，请重新核对。');
    const call = async (command: ArkCommand): Promise<ArkReply> => {
      const reply = await this.send(command, connection);
      if (reply.error) {
        if (reply.rejected && (command.action === 'register' || command.action === 'generate')) {
          r.stage = command.action === 'register' ? 'failed' : 'ready';
          await this.write(r);
        }
        throw new SettingsError(reply.error);
      }
      return reply;
    };
    if (input.action === 'register' || (input.action === 'check' && r.stage === 'registering')) {
      if (input.action === 'register') await this.write(r, input.sample);
      const reply = await call(
        input.action === 'register'
          ? { action: 'register', filename: r.filename, sample: input.sample }
          : { action: 'find', filename: r.filename }
      );
      if (!reply.fileId) throw new SettingsError('未获得文件编号，请稍后核对注册状态。');
      r.fileId = reply.fileId;
      r.stage = 'processing';
      await this.write(r);
    }
    if (input.action === 'remove' && r.stage === 'registering') {
      const found = await call({ action: 'find', filename: r.filename });
      if (!found.missing) throw new SettingsError('已发现注册文件，请先核对注册状态，再确认删除。');
      await this.workspace.clone({ op: 'delete', id: r.id });
      return;
    }
    const fileId = r.fileId;
    if (!fileId) throw new SettingsError('注册未就绪，请核对文件或重新采集。');
    const verifyFile = async () => {
      const result = await call({ action: 'check', fileId, filename: r.filename });
      if (result.fileId !== fileId || !result.state) throw new SettingsError('云端文件不匹配。');
      return result.state;
    };
    if (input.action === 'remove') {
      if (r.stage === 'generating') throw new SettingsError('请先核对上次生成结果。');
      await verifyFile();
      r.stage = 'deleting';
      await this.write(r);
      await call({ action: 'delete', fileId });
      r.stage = 'removed';
      await this.write(r);
      await this.workspace.clone({ op: 'delete', id: r.id });
      return;
    }
    if (input.action === 'check' || input.action === 'register' || input.action === 'generate') {
      const state = await verifyFile();
      if (input.action === 'check' && input.automatic && state === 'processing') return;
      r.scope = connection.accountScope;
      if (['processing', 'failed', 'ready'].includes(r.stage)) r.stage = state === 'active' ? 'ready' : state;
      if (['saved', 'trial', 'download', 'generating'].includes(r.stage) && state !== 'active')
        throw new SettingsError('该音色文件已不可用。');
      await this.write(r);
      if (state === 'failed') throw new SettingsError('方舟处理录音失败，请删除候选并重新采集。');
      if (input.action !== 'generate') return;
      if (
        state !== 'active' ||
        !['ready', 'trial', 'download'].includes(r.stage) ||
        trialPrompt(input.line).length > 10000
      )
        throw new SettingsError('请先核对文件状态、上次请求和台词长度。');
      r.stage = 'generating';
      r.line = input.line;
      r.receipt = undefined;
      r.durationMs = undefined;
      r.download = undefined;
      r.attempts.push({ at: Date.now() });
      await this.write(r);
      const resultAudio = await call({ action: 'generate', fileId, line: r.line });
      if (!resultAudio.url || !resultAudio.receipt) throw new SettingsError('生成结果未知，请先核对账单。');
      r.receipt = resultAudio.receipt;
      r.durationMs = resultAudio.durationMs;
      Object.assign(r.attempts.at(-1)!, { id: r.receipt, durationMs: r.durationMs });
      r.download = (await this.codec.encrypt(resultAudio.url)).toString('base64');
      r.stage = 'download';
      await this.write(r);
    }
    if ((input.action === 'download' || input.action === 'generate') && r.stage === 'download' && r.download) {
      const url = await this.codec.decrypt(Buffer.from(r.download, 'base64'));
      const reply = await call({ action: 'download', url });
      if (!reply.sample) throw new SettingsError('下载失败，请重试下载。');
      r.stage = 'trial';
      r.download = undefined;
      await this.write(r, undefined, reply.sample);
      return;
    }
    throw new SettingsError('音色状态已变化，请重新打开后继续。');
  }
}
