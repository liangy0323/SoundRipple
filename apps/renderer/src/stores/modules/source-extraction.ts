import { useSettingsStore } from './settings';
import { useStudioStore } from './studio';
import { useStudioTasksStore } from './studio-tasks';
import type { EpisodeSession } from '@/types';

/** 按作品和单集隔离，只记录行号、版本和处理状态。 */
const cacheKey = (id: string, episodeId: string): string => 'source-extraction:v1:' + id + ':' + episodeId;

const restore = (key: string, revision: number, source: string): EpisodeSession['extraction'] => {
  try {
    const entry = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!entry || !Number.isSafeInteger(entry.revision)) return;
    // 编辑或排除后不用旧行号，也不因重新打开再次发送。
    if (entry.revision !== revision || entry.result === 'confirmed') return 'confirmed';
    if (!Array.isArray(entry.result)) return 'failed';
    const lines = source.split(/\r\n?|\n/u);
    if (
      entry.result.every((i: number) => Number.isSafeInteger(i) && lines[i]?.trim()) &&
      new Set(entry.result).size === entry.result.length &&
      entry.result.length < lines.filter((line) => line.trim()).length
    )
      return entry.result;
    return 'failed';
  } catch {
    return undefined;
  }
};

const remember = (key: string, revision: number, result: EpisodeSession['extraction']): void => {
  try {
    // 中途退出后不能确定服务是否已计费，重启只允许主动重试。
    localStorage.setItem(key, JSON.stringify({ revision, result: result === 'pending' ? 'failed' : result }));
  } catch {
    // 本地缓存不可用时，当前会话仍能复用结果。
  }
};

/** 从任意入口打开未制作的单集时，先请求正文建议，后续分析独立确认。 */
export const useSourceExtractionStore = defineStore('source-extraction', () => {
  const studio = useStudioStore();
  const settings = useSettingsStore();
  const jobs = useStudioTasksStore();
  const pending = new Map<string, Promise<void>>();
  const confirm = (id: string, episodeId: string): void => {
    studio.getSession(id, episodeId).extraction = 'confirmed';
    remember(cacheKey(id, episodeId), studio.sourceRevision(episodeId), 'confirmed');
  };
  const prepare = (id: string, episodeId: string, retry = false): Promise<void> | undefined => {
    if (!studio.isDesktop || jobs.activeFor(id, episodeId)) return;
    const readSource = () =>
      studio.dramas.find((item) => item.id === id)?.episodes.find((item) => item.id === episodeId)?.script;
    const source = readSource();
    if (!source?.trim()) return;
    const session = studio.getSession(id, episodeId);
    if (session.stage !== 'source' || session.result) return;
    const key = cacheKey(id, episodeId);
    if (pending.has(key)) return pending.get(key);
    const revision = studio.sourceRevision(episodeId);
    if (!retry) {
      session.extraction ??= restore(key, revision, source);
      if (session.extraction !== undefined) return;
    }
    const current = settings.activeModel;
    if (!current || !settings.isLlmReady || settings.isMutating || !URL.parse(current.baseUrl)?.host) return;
    const director = { modelId: current.id, model: current.model, baseUrl: current.baseUrl };
    session.extraction = 'pending';
    remember(key, revision, 'pending');
    const request = studio
      .reviewManuscript({ id, episodeId, director })
      .then(
        (indices) => indices,
        (): 'failed' => 'failed'
      )
      .then((result) => {
        if (session.extraction !== 'pending') return;
        if (readSource() !== source || session.stage !== 'source' || studio.sourceRevision(episodeId) !== revision) {
          session.extraction = 'confirmed';
          return;
        }
        session.extraction = result;
        remember(key, revision, result);
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
  return { prepare, confirm };
});
