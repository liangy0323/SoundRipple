import { MODEL_PRESETS, PRESET_PROVIDERS } from '@soundripple/shared';
import type {
  AppRuntimeInfo,
  RootChoice,
  StorageProgress,
  SettingsAPI,
  ChatModelSettings,
  ModelFields,
  ModelProvider,
  SettingsChange,
  SettingsSnapshot,
  ArkSpeechDraft,
  StudioPreferences,
  ThinkingEffort,
} from '@soundripple/shared';

import type {
  AddLlmModelInput,
  ConnectionTestResult,
  ExportSettingsConfig,
  LoudnessTarget,
  ModelConnectionState,
  SettingsLoadStatus,
  SettingsTabId,
  StartupCheckItem,
  UpdateCheckStatus,
} from '@/types';
import { isValidHttpUrl } from '@/utils';
import { useStudioStore } from './studio';

const applyChange = (change: SettingsChange): Promise<SettingsSnapshot> =>
  getSettingsAPI()
    .apply(change)
    .catch((error: unknown) => {
      throw new Error(
        error instanceof Error
          ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
          : '设置保存失败，请重试。'
      );
    });

const getSettingsAPI = (): SettingsAPI => {
  if (!window.electronAPI?.settings) throw new Error('请重启桌面应用以加载设置服务。');
  return window.electronAPI.settings;
};

const loudnessToUi = (value: StudioPreferences['loudnessTarget']): LoudnessTarget =>
  value === -16 ? '-16' : value === -14 ? '-14' : 'raw';

const loudnessFromUi = (value: LoudnessTarget): StudioPreferences['loudnessTarget'] =>
  value === '-16' ? -16 : value === '-14' ? -14 : null;

const inspectAudio = async (): Promise<boolean> => {
  let audioReady = false;
  try {
    const context = new OfflineAudioContext(1, 128, 24000);
    const source = context.createOscillator();
    source.connect(context.destination);
    source.start();
    const rendered = await context.startRendering();
    audioReady = rendered.getChannelData(0).some((n) => n !== 0) && !!new Audio().canPlayType('audio/wav');
  } catch {
    // 检测失败只影响本地音频项，不影响保存的服务配置。
  }
  return audioReady;
};

/**
 * 仅保存主进程返回的公开快照，密钥只通过提交动作单向传入。
 */
export const useSettingsStore = defineStore('settings', () => {
  const snapshot = ref<SettingsSnapshot>({
    models: [],
    activeModelId: null,
    globalProxyUrl: 'http://127.0.0.1:7897',
    ark: {
      hasKey: false,
      hasAccessKeys: false,
      catalogCount: 0,
      avatarCount: 0,
      sampleCount: 0,
      proxyMode: 'direct',
      customProxyUrl: '',
    },
    workRoot: '',
    workspaceDirectory: '',
    exportFormat: 'wav',
    loudnessTarget: -16,
    withLrc: true,
    skipStartupCheck: false,
  });
  const loadStatus = ref<SettingsLoadStatus>('idle');
  const loadError = ref('');
  const isMutating = ref(false);

  const modelTestStates = reactive<Record<string, ModelConnectionState>>({});
  const modelTestTokens = new Map<string, number>();

  const cacheBytes = ref(0);
  const cacheRevision = ref('');
  const workspaceReady = ref(false);
  const audioReady = ref(false);
  let inspectionSeq = 0;
  const lastCacheClearedAt = ref('');
  const isClearingCache = ref(false);
  const cacheError = ref('');

  const isStartupCheckOpen = ref(false);

  const appRuntimeInfo = ref<AppRuntimeInfo | null>(null);
  const isAppInfoLoaded = ref(false);
  const updateStatus = ref<UpdateCheckStatus>('idle');
  const updateLatestVersion = ref('');
  const updateMessage = ref('');

  let readSeq = 0;
  let commitSeq = 0;
  let applyQueue: Promise<void> = Promise.resolve();
  let updateCheckSeq = 0;

  const commitSnapshot = (next: SettingsSnapshot): void => {
    commitSeq += 1;
    snapshot.value = next;
    loadStatus.value = 'ready';
    loadError.value = '';
  };

  const enqueueApply = (change: SettingsChange): Promise<SettingsSnapshot> => {
    const run = applyQueue.then(async () => {
      isMutating.value = true;
      try {
        const next = await applyChange(change);
        const previousRoot = snapshot.value.workRoot;
        commitSnapshot(next);
        if (change.type === 'removeArk' || change.type === 'saveArk') {
          arkSyncError.value = '';
          await Promise.all([useStudioStore().refreshSpeakers(), useStudioStore().cloneAction({ action: 'list' })]);
        }
        if (previousRoot !== next.workRoot) await refreshLocal();
        if (change.type === 'globalProxy')
          for (const model of next.models) if (model.proxyMode === 'global') clearModelTestState(model.id);
        return next;
      } finally {
        isMutating.value = false;
      }
    });
    applyQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const presetTemplates = PRESET_PROVIDERS.map((provider) => {
    const [label, model, baseUrl] = MODEL_PRESETS[provider];
    return {
      provider,
      label,
      model,
      baseUrl,
      proxyMode: (['gemini', 'openai', 'anthropic'].includes(provider)
        ? 'global'
        : 'direct') as ChatModelSettings['proxyMode'],
    };
  });

  const models = computed<ChatModelSettings[]>(() => snapshot.value.models);
  const personalModels = computed<ChatModelSettings[]>(() => models.value.filter((item) => !item.preset));
  const presetModels = computed<ChatModelSettings[]>(() => models.value.filter((item) => item.preset));
  const configuredModels = computed<ChatModelSettings[]>(() => models.value.filter((item) => item.configured));

  const activeModelId = computed<string | null>(() => snapshot.value.activeModelId);
  const activeModel = computed<ChatModelSettings | null>(() => {
    if (!activeModelId.value) return null;
    return models.value.find((item) => item.id === activeModelId.value) ?? null;
  });

  const needsFirstModel = computed<boolean>(() => activeModelId.value === null);
  const hasConfiguredModel = computed<boolean>(() => activeModel.value !== null);

  const isLlmReady = computed<boolean>(() => {
    const current = activeModel.value;
    if (!current || !current.baseUrl.trim() || !current.model.trim()) return false;
    return current.hasKey && (current.proxyMode !== 'global' || isGlobalProxyValid.value);
  });
  const ark = computed(() => snapshot.value.ark);
  const isArkReady = computed(
    () =>
      ark.value.hasKey &&
      ark.value.hasAccessKeys &&
      ark.value.sampleCount > 0 &&
      (ark.value.proxyMode !== 'global' || isGlobalProxyValid.value)
  );
  const globalProxyUrl = computed<string>(() => snapshot.value.globalProxyUrl);
  const isGlobalProxyValid = computed<boolean>(() => isValidHttpUrl(globalProxyUrl.value));

  const exportConfig = computed<ExportSettingsConfig>(() => ({
    defaultFormat: snapshot.value.exportFormat,
    defaultLoudness: loudnessToUi(snapshot.value.loudnessTarget),
    exportLrcSubtitle: snapshot.value.withLrc,
  }));

  const appVersion = computed<string>(() => appRuntimeInfo.value?.version || '');

  const startupChecks = computed<StartupCheckItem[]>(() => {
    const root = snapshot.value.workRoot;
    const llm = activeModel.value;
    const proxyHint = llm?.proxyMode === 'global' ? '全局代理' : llm?.proxyMode === 'custom' ? '独立代理' : '直连';

    return [
      {
        id: 'workspace',
        title: '本地工作根目录',
        status: workspaceReady.value ? 'ready' : 'missing',
        statusLabel: workspaceReady.value ? '可读写' : '不可读写',
        detail: root,
        hint: '更改工作目录时一起迁移作品库和媒体文件。',
        targetTab: 'storage',
        actionLabel: '查看目录',
      },
      {
        id: 'audio',
        title: '本地音频处理',
        status: audioReady.value ? 'ready' : 'missing',
        statusLabel: audioReady.value ? '已就绪' : '不可用',
        detail: '检测 WAV 播放支持和本机离线音频渲染。',
        hint: '此项不包含扬声器和成片导出测试。',
        targetTab: 'export',
      },
      {
        id: 'llm',
        title: '编剧与导演聊天模型',
        status: isLlmReady.value ? 'ready' : 'missing',
        statusLabel: isLlmReady.value && llm ? `已配置 · ${llm.label}` : '待配置',
        detail:
          isLlmReady.value && llm
            ? `${llm.label} · ${llm.model}（${proxyHint}）`
            : llm
              ? `当前默认 ${llm.label} 的密钥、型号或代理配置不完整`
              : '尚未添加或启用聊天模型',
        hint: '未配置云端服务时仍可浏览本地作品、音色与素材，设置页可随时补填。',
        targetTab: 'models',
        actionLabel: '去配置模型',
      },
      {
        id: 'tts',
        title: '配音引擎',
        status: isArkReady.value ? 'ready' : 'missing',
        statusLabel: isArkReady.value ? '已配置' : '待配置',
        detail: isArkReady.value ? '火山方舟 · Seed Audio 1.5' : '请配置火山方舟并同步内置音色',
        hint: '密钥经桌面安全存储加密保存，连接检测仅在手动点击后触发。',
        targetTab: 'speech',
        actionLabel: '去配置语音',
      },
    ];
  });

  const readyCheckCount = computed<number>(() => startupChecks.value.filter((item) => item.status === 'ready').length);
  const missingCheckCount = computed<number>(
    () => startupChecks.value.filter((item) => item.status === 'missing').length
  );
  const isAllEnvironmentReady = computed<boolean>(() => missingCheckCount.value === 0);
  const getModelById = (id: string): ChatModelSettings | undefined => models.value.find((item) => item.id === id);

  const getModelTestState = (id: string): ModelConnectionState =>
    modelTestStates[id] ?? { status: 'idle', message: '' };

  const clearModelTestState = (id: string): void => {
    modelTestTokens.set(id, (modelTestTokens.get(id) ?? 0) + 1);
    delete modelTestStates[id];
  };

  const refreshLocal = async (): Promise<void> => {
    const seq = ++inspectionSeq;
    try {
      const [result, audio] = await Promise.all([getSettingsAPI().inspectLocal(), inspectAudio()]);
      if (seq !== inspectionSeq || result.workRoot !== snapshot.value.workRoot) return;
      workspaceReady.value = result.workspaceReady;
      audioReady.value = audio;
      cacheBytes.value = result.cacheBytes ?? 0;
      cacheRevision.value = result.cacheRevision;
      lastCacheClearedAt.value = result.cacheClearedAt ? new Date(result.cacheClearedAt).toLocaleString() : '';
      cacheError.value = result.cacheBytes === null ? '无法读取缓存，请检查工作目录及权限。' : '';
    } catch {
      if (seq !== inspectionSeq) return;
      workspaceReady.value = false;
      audioReady.value = false;
      cacheBytes.value = 0;
      cacheRevision.value = '';
      lastCacheClearedAt.value = '';
      cacheError.value = '读取本地环境失败，请重试。';
    }
  };

  const loadSettings = async (): Promise<boolean> => {
    const seq = ++readSeq;
    const baseCommit = commitSeq;
    loadStatus.value = 'loading';
    loadError.value = '';
    try {
      const next = await getSettingsAPI().read();
      if (seq !== readSeq || baseCommit !== commitSeq) return true;
      commitSnapshot(next);
      await refreshLocal();
      return true;
    } catch (error) {
      if (seq !== readSeq || baseCommit !== commitSeq) return false;
      loadStatus.value = 'error';
      loadError.value = error instanceof Error && error.message ? error.message : '读取应用设置失败，请重试。';
      return false;
    }
  };

  const ensureLoaded = async (): Promise<boolean> => {
    if (loadStatus.value === 'ready') return true;
    return loadSettings();
  };

  const loadAppRuntimeInfo = async (): Promise<void> => {
    if (isAppInfoLoaded.value) return;
    const info = (await window.electronAPI?.app.getInfo().catch(() => null)) ?? null;
    appRuntimeInfo.value = info;
    isAppInfoLoaded.value = Boolean(info);
  };

  const addModel = async (provider: ModelProvider, input: AddLlmModelInput): Promise<string> => {
    const previousIds = new Set(models.value.map((item) => item.id));
    const fields: ModelFields = {
      model: input.model.trim(),
      baseUrl: input.baseUrl.trim(),
      proxyMode: input.proxyMode,
      customProxyUrl: input.proxyMode === 'custom' ? input.customProxyUrl.trim() : '',
    };
    const trimmedKey = input.apiKey.trim();
    if (trimmedKey) {
      fields.apiKey = trimmedKey;
    }

    const next = await enqueueApply({
      type: 'addModel',
      provider,
      label: input.label.trim(),
      fields,
    });
    const created = next.models.find((item) => !item.preset && !previousIds.has(item.id));
    return created?.id ?? next.activeModelId ?? '';
  };

  const updateModel = async (id: string, fields: Partial<ModelFields>): Promise<SettingsSnapshot> => {
    clearModelTestState(id);
    return enqueueApply({
      type: 'updateModel',
      id,
      fields,
    });
  };

  const activateModel = async (id: string): Promise<SettingsSnapshot> => enqueueApply({ type: 'activateModel', id });

  const removeModel = async (id: string): Promise<SettingsSnapshot> => {
    clearModelTestState(id);
    return enqueueApply({ type: 'removeModel', id });
  };

  const setThinkingEffort = async (effort: ThinkingEffort | null, id?: string): Promise<SettingsSnapshot | null> => {
    const targetId = id ?? activeModelId.value;
    if (!targetId) return null;
    const target = getModelById(targetId);
    if (!target) return null;
    return enqueueApply({
      type: 'setEffort',
      id: target.id,
      model: target.model,
      effort,
    });
  };

  const testModelConnection = async (id: string): Promise<ConnectionTestResult> => {
    const currentState = getModelTestState(id);
    if (currentState.status === 'testing') {
      return { ok: false, message: '正在检测中，请稍候。' };
    }
    const token = (modelTestTokens.get(id) ?? 0) + 1;
    modelTestTokens.set(id, token);
    modelTestStates[id] = { status: 'testing', message: '正在检测连接…' };

    try {
      const result = await getSettingsAPI().test({ type: 'model', id });
      if (modelTestTokens.get(id) === token) {
        modelTestStates[id] = {
          status: result.ok ? 'ok' : 'error',
          message: result.message,
        };
      }
      return result;
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : '连接检测失败，请稍后重试。';
      if (modelTestTokens.get(id) === token) {
        modelTestStates[id] = { status: 'error', message };
      }
      return { ok: false, message };
    }
  };

  const saveArk = (draft: ArkSpeechDraft): Promise<SettingsSnapshot> => enqueueApply({ type: 'saveArk', draft });
  const removeArk = (): Promise<SettingsSnapshot> => enqueueApply({ type: 'removeArk' });
  const preflightSpeech = (): Promise<ConnectionTestResult> => getSettingsAPI().preflightSpeech();
  const arkSyncing = ref(false);
  const arkSyncError = ref('');
  const syncArkCatalog = async (force = false): Promise<void> => {
    const { hasKey, hasAccessKeys, sampleCount, avatarCount } = ark.value;
    if (arkSyncing.value || !hasKey || !hasAccessKeys || (!force && sampleCount && avatarCount)) return;
    arkSyncing.value = true;
    arkSyncError.value = '';
    try {
      const result = await applyChange({ type: 'syncArkSpeakers' });
      snapshot.value.ark = result.ark;
      await useStudioStore().refreshSpeakers();
    } catch (error) {
      arkSyncError.value = error instanceof Error ? error.message : '同步火山音色失败，请重试。';
    } finally {
      arkSyncing.value = false;
    }
  };
  // 仅老版已同步目录缺失资料时，在第一次打开音色页或选角弹窗时补一次。
  let profileAttempted = false;
  const ensureSpeakerProfiles = async (): Promise<void> => {
    if (profileAttempted || !useStudioStore().needsProfile || !(await ensureLoaded())) return;
    if (profileAttempted || arkSyncing.value || !ark.value.hasAccessKeys) return;
    profileAttempted = true;
    await syncArkCatalog(true);
  };

  const updateGlobalProxy = async (url: string): Promise<SettingsSnapshot> =>
    enqueueApply({
      type: 'globalProxy',
      url: url.trim(),
    });

  const updatePreferences = async (patch: Partial<StudioPreferences>): Promise<SettingsSnapshot> =>
    enqueueApply({
      type: 'preferences',
      patch,
    });

  const updateExportConfig = async (patch: Partial<ExportSettingsConfig>): Promise<SettingsSnapshot> => {
    const prefPatch: Partial<StudioPreferences> = {};
    if (patch.defaultFormat !== undefined) prefPatch.exportFormat = patch.defaultFormat;
    if (patch.defaultLoudness !== undefined) prefPatch.loudnessTarget = loudnessFromUi(patch.defaultLoudness);
    if (patch.exportLrcSubtitle !== undefined) prefPatch.withLrc = patch.exportLrcSubtitle;
    return updatePreferences(prefPatch);
  };

  const storageProgress = shallowRef<StorageProgress>();
  const workspaceRoot = computed(() => snapshot.value.workRoot);

  const updateWorkspaceRoot = async (choice: RootChoice): Promise<boolean> => {
    if (storageProgress.value || isClearingCache.value) return false;
    const api = getSettingsAPI();
    const unsubscribe = api.onStorageProgress((progress) => {
      storageProgress.value = progress;
    });
    try {
      await applyQueue;
      const next = await api.pickRoot(choice);
      if (!next) return false;
      commitSnapshot(next);
      await refreshLocal();
      return true;
    } catch (error) {
      throw new Error(
        error instanceof Error
          ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
          : '工作目录切换失败。',
        { cause: error }
      );
    } finally {
      unsubscribe();
      storageProgress.value = undefined;
    }
  };

  const clearAudioCache = async (revision = cacheRevision.value): Promise<number> => {
    if (isClearingCache.value || cacheBytes.value === 0) return 0;
    isClearingCache.value = true;
    cacheError.value = '';
    try {
      const freed = await getSettingsAPI().clearCache(revision);
      await refreshLocal();
      return freed;
    } catch (error) {
      await refreshLocal();
      cacheError.value = error instanceof Error && error.message ? error.message : '缓存清理失败，请重试';
      throw error;
    } finally {
      isClearingCache.value = false;
    }
  };

  const checkForUpdates = async (): Promise<void> => {
    if (updateStatus.value === 'checking') return;
    const seq = ++updateCheckSeq;
    updateStatus.value = 'checking';
    updateLatestVersion.value = '';
    updateMessage.value = '正在检查更新…';

    try {
      const result = await getSettingsAPI().checkUpdates();
      if (seq !== updateCheckSeq) return;
      updateStatus.value = result.status;
      updateLatestVersion.value = result.latestVersion ?? '';
      updateMessage.value = result.message;
    } catch (error) {
      if (seq !== updateCheckSeq) return;
      updateStatus.value = 'error';
      updateLatestVersion.value = '';
      updateMessage.value = error instanceof Error && error.message ? error.message : '检查更新失败，请重试';
    }
  };

  const resetUpdateCheck = (): void => {
    updateCheckSeq += 1;
    updateStatus.value = 'idle';
    updateLatestVersion.value = '';
    updateMessage.value = '';
  };

  const openStartupCheck = (): void => {
    isStartupCheckOpen.value = true;
  };

  const isSettingsOpen = ref(false);
  const settingsTab = ref<SettingsTabId>('models');

  return {
    isSettingsOpen,
    settingsTab,
    workspaceRoot,
    arkSyncing,
    arkSyncError,
    syncArkCatalog,
    ensureSpeakerProfiles,
    snapshot,
    loadStatus,
    loadError,
    isMutating,
    presetTemplates,
    models,
    personalModels,
    presetModels,
    configuredModels,
    activeModelId,
    activeModel,
    needsFirstModel,
    hasConfiguredModel,
    isLlmReady,
    ark,
    isArkReady,
    saveArk,
    removeArk,
    preflightSpeech,
    globalProxyUrl,
    isGlobalProxyValid,
    exportConfig,
    cacheBytes,
    lastCacheClearedAt,
    isClearingCache,
    cacheError,
    isStartupCheckOpen,
    appRuntimeInfo,
    appVersion,
    updateStatus,
    updateLatestVersion,
    updateMessage,
    startupChecks,
    readyCheckCount,
    missingCheckCount,
    isAllEnvironmentReady,
    getModelById,
    getModelTestState,
    clearModelTestState,
    loadSettings,
    ensureLoaded,
    loadAppRuntimeInfo,
    addModel,
    updateModel,
    activateModel,
    removeModel,
    setThinkingEffort,
    testModelConnection,
    updateGlobalProxy,
    updatePreferences,
    updateExportConfig,
    updateWorkspaceRoot,
    storageProgress,
    clearAudioCache,
    cacheRevision,
    refreshLocal,
    checkForUpdates,
    resetUpdateCheck,
    openStartupCheck,
  };
});
