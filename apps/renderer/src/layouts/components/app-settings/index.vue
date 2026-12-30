<template>
  <div class="app-settings">
    <aside class="app-settings__sidebar" aria-label="设置">
      <button type="button" class="app-settings__back" @click="emits('close')">
        <base-icon icon="ArrowLeft" :size="16" aria-hidden="true" />
        返回工作区
      </button>

      <base-scrollbar class="app-settings__menu">
        <div role="tablist" aria-label="设置分类" aria-orientation="vertical" @keydown="handleOptionNavigation">
          <template v-for="tab in tabs" :key="tab.id">
            <div v-if="tab.group" class="app-settings__group">{{ tab.group }}</div>
            <button
              :id="'settings-tab-' + tab.id"
              ref="tabRefs"
              role="tab"
              aria-controls="settings-panel"
              :aria-selected="settingsTab === tab.id"
              :tabindex="settingsTab === tab.id ? 0 : -1"
              type="button"
              class="app-settings__tab"
              @click="settingsTab = tab.id"
            >
              <base-icon :icon="tab.icon" :size="19" :stroke-width="1.8" aria-hidden="true" />
              {{ tab.label }}
            </button>
          </template>
        </div>
      </base-scrollbar>
    </aside>

    <main class="app-settings__workspace" aria-label="应用设置">
      <base-scrollbar :key="settingsTab">
        <div
          id="settings-panel"
          role="tabpanel"
          :aria-labelledby="'settings-tab-' + settingsTab"
          class="app-settings__content"
        >
          <header class="app-settings__head">
            <div>
              <h1>{{ currentTab.label }}</h1>
              <p>{{ currentTab.description }}</p>
            </div>

            <div v-if="settingsTab === 'models' && loadStatus === 'ready'" class="app-settings__actions">
              <base-button
                v-if="needsFirstModel"
                variant="ghost"
                size="sm"
                @click="isBrowsingPresets = !isBrowsingPresets"
              >
                {{ isBrowsingPresets ? '返回快捷添加' : '查看预设列表' }}
              </base-button>
              <base-button v-if="!needsFirstModel || isBrowsingPresets" variant="primary" @click="isAddingModel = true">
                <base-icon icon="Plus" :size="16" aria-hidden="true" />
                新增模型
              </base-button>
            </div>
          </header>

          <div v-if="loadStatus === 'error' && settingsTab !== 'about'" class="settings-section" role="alert">
            <p>{{ loadError || '读取应用设置失败' }}</p>
            <base-button size="sm" @click="handleRetryLoadSettings">重试</base-button>
          </div>
          <p v-else-if="loadStatus !== 'ready' && settingsTab !== 'about'" class="settings-section">
            正在读取应用设置…
          </p>
          <model-panel
            v-else-if="settingsTab === 'models'"
            v-model:adding="isAddingModel"
            v-model:browsing-presets="isBrowsingPresets"
            :proxy-options="proxyModeOptions"
          />

          <speech-panel v-else-if="settingsTab === 'speech'" :proxy-options="proxyModeOptions" />

          <template v-else-if="settingsTab === 'proxy'">
            <section class="settings-section">
              <h2>全局代理</h2>
              <settings-row label="代理地址" :description="globalProxyDescription">
                <base-input
                  v-model="proxyDraft"
                  class="settings-section__input"
                  :invalid="isGlobalProxyInvalidNotice"
                  aria-label="全局代理地址"
                  placeholder="http://127.0.0.1:7897"
                  :disabled="savingProxy"
                  @keydown.enter.prevent="handleCommitGlobalProxy"
                />
                <base-button
                  v-if="proxyDirty"
                  size="sm"
                  variant="ghost"
                  :disabled="savingProxy"
                  @click="proxyDraft = globalProxyUrl"
                  >取消</base-button
                >
                <base-button
                  size="sm"
                  variant="primary"
                  :loading="savingProxy"
                  :disabled="!proxyDirty || isGlobalProxyInvalidNotice"
                  @click="handleCommitGlobalProxy"
                  >保存</base-button
                >
              </settings-row>
            </section>

            <section class="settings-section">
              <h2>服务连接方式</h2>
              <settings-row
                v-for="item in connections"
                :key="item.id"
                :label="item.label"
                :description="item.description"
              >
                <span v-if="item.hasMissingGlobalProxy" class="settings-section__warning">全局地址无效</span>
                <base-button size="sm" variant="ghost" @click="settingsTab = item.tab">
                  {{ item.badge }}
                  <base-icon icon="ChevronRight" :size="15" aria-hidden="true" />
                </base-button>
              </settings-row>
            </section>
          </template>

          <section v-else-if="settingsTab === 'export'" class="settings-section">
            <h2>成片与字幕</h2>
            <settings-row label="音频格式" description="分轨打包保留人声（含随段场景声）、独立音效与背景音乐">
              <base-segmented
                :model-value="exportConfig.defaultFormat"
                :options="exportFormatOptions"
                aria-label="默认音频格式"
                @update:model-value="handleExportFormatChange"
              />
            </settings-row>

            <settings-row label="响度标准化" description="统一成片的整体音量">
              <base-segmented
                :model-value="exportConfig.defaultLoudness"
                :options="loudnessOptions"
                aria-label="默认响度目标"
                @update:model-value="handleLoudnessChange"
              />
            </settings-row>

            <settings-row label="同步导出字幕" description="根据最终混音时间轴生成同名 .lrc 文件">
              <base-switch
                :model-value="exportConfig.exportLrcSubtitle"
                aria-label="同步导出同名 .lrc 时间轴字幕"
                @update:model-value="handleLrcSubtitleToggle"
              />
            </settings-row>
          </section>

          <template v-else-if="settingsTab === 'storage'">
            <section class="settings-section">
              <h2>本地工作目录</h2>
              <settings-row label="根目录" description="更换目录将迁移作品库和媒体文件，校验成功后可选择清理旧副本。">
                <span class="settings-section__path" :title="workspaceRoot">{{ workspaceRoot }}</span>
                <base-button size="sm" :disabled="isClearingCache" @click="handleMove(false)">迁移目录</base-button>
                <base-button size="sm" variant="secondary" :disabled="isClearingCache" @click="handleMove(true)"
                  >恢复默认</base-button
                >
              </settings-row>
              <settings-row
                v-for="dir in workspaceSubDirs"
                :key="dir.name"
                :label="dir.label"
                :description="dir.purpose"
              >
                <span class="settings-section__path">{{ dir.path }}</span>
              </settings-row>
            </section>

            <section class="settings-section">
              <h2>缓存管理</h2>
              <settings-row
                label="临时音频缓存"
                :description="cacheError || '清理可重新下载的内置试听，保留工程原稿、参考干声、已入库素材与成片'"
              >
                <span class="settings-section__muted u-tabular">
                  {{ cacheRevision ? formattedCacheSize : '大小未知'
                  }}{{ lastCacheClearedAt ? ` · ${lastCacheClearedAt}清理` : '' }}
                </span>
                <base-button
                  size="sm"
                  variant="secondary"
                  :loading="isClearingCache"
                  :disabled="!!cacheRevision && cacheBytes === 0"
                  @click="cacheRevision ? handleClearCache() : refreshLocal()"
                >
                  {{ !cacheRevision ? '重新检测' : cacheBytes === 0 ? '已清理' : '清理缓存' }}
                </base-button>
              </settings-row>
            </section>
          </template>

          <section v-else class="settings-section">
            <h2>应用信息</h2>
            <settings-row label="SoundRipple" :description="aboutVersionSummary">
              <span
                v-if="updateMessage"
                role="status"
                class="settings-section__status"
                :class="{
                  'settings-section__status--ok': updateStatus === 'current' || updateStatus === 'available',
                  'settings-section__status--error': updateStatus === 'error',
                }"
              >
                {{ updateMessage }}
              </span>
              <base-button
                size="sm"
                variant="secondary"
                :loading="updateStatus === 'checking'"
                @click="handleCheckUpdates"
              >
                <base-icon v-if="updateStatus !== 'checking'" icon="RefreshCw" :size="15" aria-hidden="true" />
                {{ updateStatus === 'checking' ? '检查中…' : updateStatus === 'error' ? '重试检查' : '检查更新' }}
              </base-button>
            </settings-row>

            <settings-row label="运行环境" :description="`${readyCheckCount} / ${startupChecks.length} 项已就绪`">
              <base-button size="sm" variant="secondary" @click="runStartupCheck">
                <base-icon icon="ShieldCheck" :size="15" aria-hidden="true" />
                运行环境检测
              </base-button>
            </settings-row>

            <settings-row
              label="音频与隐私"
              description="作品与原稿保存在本机，模型与语音密钥经桌面安全存储加密保存。连接检测与云端操作仅在用户显式触发后执行。"
            />
          </section>
        </div>
      </base-scrollbar>
    </main>
    <base-toast v-model="notice.message" :tone="notice.tone" />
    <base-dialog
      :model-value="!!confirmation"
      :title="confirmation?.title ?? ''"
      @update:model-value="resolveConfirmation(false)"
    >
      <p>{{ confirmation?.message }}</p>
      <template #footer>
        <base-button @click="resolveConfirmation(false)">取消</base-button>
        <base-button variant="danger" @click="resolveConfirmation(true)">{{ confirmation?.confirmText }}</base-button>
      </template>
    </base-dialog>
  </div>
</template>

<script setup lang="ts">
import { confirmDialog, toast, notice, confirmation, resolveConfirmation } from './composables/use-feedback';
import { useSettingsStore, useStudioStore } from '@/stores';
import type { ExportFormat, LoudnessTarget, LucideIconName, ProxyMode, SegmentedOption, SettingsTabId } from '@/types';
import { formatStorageSize, handleOptionNavigation, isValidHttpUrl } from '@/utils';

import ModelPanel from './model-panel.vue';
import SettingsRow from './settings-row.vue';
import SpeechPanel from './ark-speech-panel.vue';

/**
 * 对外通知的事件及参数顺序
 */
interface Emits {
  /**
   * 请求关闭设置中心并返回原工作区
   */
  close: [];
}

const emits = defineEmits<Emits>();

const settingsStore = useSettingsStore();
const studio = useStudioStore();
const {
  loadStatus,
  loadError,
  activeModel,
  settingsTab,
  workspaceRoot,
  ark,
  globalProxyUrl,
  isGlobalProxyValid,
  exportConfig,
  cacheBytes,
  lastCacheClearedAt,
  cacheRevision,
  isClearingCache,
  cacheError,
  startupChecks,
  readyCheckCount,
  needsFirstModel,
  appVersion,
  appRuntimeInfo,
  updateStatus,
  updateMessage,
} = storeToRefs(settingsStore);
const {
  loadSettings,
  ensureLoaded,
  updateGlobalProxy,
  updateWorkspaceRoot,
  updateExportConfig,
  clearAudioCache,
  refreshLocal,
  checkForUpdates,
  resetUpdateCheck,
  openStartupCheck,
  loadAppRuntimeInfo,
} = settingsStore;

const tabs: ReadonlyArray<{
  id: SettingsTabId;
  label: string;
  icon: LucideIconName;
  group?: string;
  description: string;
}> = [
  {
    id: 'models',
    group: 'AI 服务',
    label: '模型管理',
    icon: 'Cpu',
    description: '管理剧本分析和 AI 编导共用的聊天模型。',
  },
  {
    id: 'speech',
    label: '语音服务',
    icon: 'AudioLines',
    description: '配置火山方舟 Seed Audio 1.5。配音密钥与聊天模型分开保存。',
  },
  {
    id: 'proxy',
    label: '网络代理',
    icon: 'Globe',
    description: '管理全局代理地址，查看并快速定位各项服务的连接方式。',
  },
  {
    id: 'export',
    group: '应用',
    label: '导出设置',
    icon: 'FolderOutput',
    description: '设置单集导出的默认参数。当前仅保存偏好，成片导出尚未接入。',
  },
  {
    id: 'storage',
    label: '存储管理',
    icon: 'FolderOpen',
    description: '管理本地工作目录路径与临时音频缓存。',
  },
  {
    id: 'about',
    group: '其他',
    label: '关于 SoundRipple',
    icon: 'Info',
    description: '查看应用版本、检查更新与本机运行环境检测。',
  },
];

const proxyModeOptions: readonly SegmentedOption<ProxyMode>[] = [
  { value: 'direct', label: '直连' },
  { value: 'global', label: '全局代理' },
  { value: 'custom', label: '独立代理' },
];

const exportFormatOptions: readonly SegmentedOption<ExportFormat>[] = [
  { value: 'wav', label: 'WAV 母带' },
  { value: 'mp3_320', label: 'MP3 320k' },
  { value: 'flac', label: 'FLAC 无损' },
  { value: 'stems', label: '分轨打包' },
];

const loudnessOptions: readonly SegmentedOption<LoudnessTarget>[] = [
  { value: '-16', label: '-16 LUFS（播客）' },
  { value: '-14', label: '-14 LUFS（视频）' },
  { value: 'raw', label: '保持原始电平' },
];

const isAddingModel = ref(false);
const isBrowsingPresets = ref(false);
const proxyDraft = ref(globalProxyUrl.value);
const savingProxy = ref(false);
const proxyDirty = computed(() => proxyDraft.value.trim() !== globalProxyUrl.value);
const tabRefs = useTemplateRef<HTMLButtonElement[]>('tabRefs');
const triggerElement = typeof document !== 'undefined' ? document.activeElement : null;

const handleEscape = (event: KeyboardEvent): void => {
  if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open],:popover-open'))
    emits('close');
};

const currentTab = computed(() => tabs.find((item) => item.id === settingsTab.value) ?? tabs[0]);
const formattedCacheSize = computed(() => formatStorageSize(cacheBytes.value));

const hasServiceUsingGlobalProxy = computed<boolean>(
  () => activeModel.value?.proxyMode === 'global' || ark.value.proxyMode === 'global'
);

const isGlobalProxyInvalidNotice = computed<boolean>(() => {
  const trimmed = proxyDraft.value.trim();
  if (trimmed.length > 0 && !isValidHttpUrl(trimmed)) return true;
  return hasServiceUsingGlobalProxy.value && !trimmed;
});

const globalProxyDescription = computed<string>(() => {
  if (isGlobalProxyInvalidNotice.value) {
    return '请填写有效的 HTTP 或 HTTPS 代理地址（如 http://127.0.0.1:7897）';
  }
  return '仅对已选择「全局代理」的服务生效，点击保存或按回车生效';
});

const workspaceSubDirs = computed(() => {
  const root = workspaceRoot.value.replace(/[\\/]+$/, '');
  const separator = workspaceRoot.value.startsWith('/') ? '/' : '\\';
  return [
    {
      name: 'workspace',
      label: '作品库',
      purpose: '数据库、原稿、封面和任务进度',
      path: settingsStore.snapshot.workspaceDirectory,
    },
    { name: 'exports', label: '成品', purpose: '工作目录内的导出文件', path: root + separator + 'exports' },
    { name: 'projects', label: '有声剧工程', purpose: '工程媒体文件', path: `${root}${separator}projects` },
    { name: 'voices', label: '音色干声', purpose: '保存音色参考干声', path: `${root}${separator}voices` },
    { name: 'imports', label: '本地素材', purpose: '保存导入素材副本', path: root + separator + 'imports' },
    { name: 'cache', label: '临时缓存', purpose: '试听和制作过程中的临时音频', path: `${root}${separator}cache` },
  ];
});

const aboutVersionSummary = computed<string>(() => {
  const info = appRuntimeInfo.value;
  if (info?.electronVersion) {
    return `当前版本 v${appVersion.value} · Electron ${info.electronVersion}`;
  }
  return '暂未读取到桌面应用版本';
});

const proxyLabel = (mode: ProxyMode): string => proxyModeOptions.find((option) => option.value === mode)?.label ?? mode;

const connections = computed(() => {
  const llm = activeModel.value;
  return [
    {
      id: 'llm',
      tab: 'models' as SettingsTabId,
      label: llm ? `聊天模型 · ${llm.label}` : '聊天模型',
      badge: llm ? proxyLabel(llm.proxyMode) : '去配置',
      description: llm
        ? llm.proxyMode === 'custom'
          ? llm.customProxyUrl || '尚未填写独立代理地址'
          : undefined
        : '尚未配置或启用默认聊天模型',
      hasMissingGlobalProxy: Boolean(llm && llm.proxyMode === 'global' && !isGlobalProxyValid.value),
    },
    {
      id: 'ark',
      tab: 'speech' as SettingsTabId,
      label: '语音服务 · 火山方舟',
      badge: proxyLabel(ark.value.proxyMode),
      description: ark.value.proxyMode === 'custom' ? ark.value.customProxyUrl : undefined,
      hasMissingGlobalProxy: ark.value.proxyMode === 'global' && !isGlobalProxyValid.value,
    },
  ];
});

const handleRetryLoadSettings = (): void => {
  void loadSettings();
};

const handleCommitGlobalProxy = async (): Promise<void> => {
  const nextUrl = proxyDraft.value.trim();
  if (savingProxy.value || !proxyDirty.value || isGlobalProxyInvalidNotice.value) return;
  savingProxy.value = true;
  try {
    await updateGlobalProxy(nextUrl);
    proxyDraft.value = globalProxyUrl.value;
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '全局代理保存失败');
  } finally {
    savingProxy.value = false;
  }
};

const handleMove = async (reset: boolean): Promise<void> => {
  if (studio.saving || !(await studio.flush())) {
    toast.error('请先完成当前作品的保存。');
    return;
  }
  try {
    if (await updateWorkspaceRoot(reset ? 'default' : 'choose')) toast.info('已切换工作目录，后台任务已恢复。');
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '工作目录切换失败');
  }
};

const handleExportFormatChange = async (value: ExportFormat | null): Promise<void> => {
  if (!value || value === exportConfig.value.defaultFormat) return;
  try {
    await updateExportConfig({ defaultFormat: value });
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '保存默认格式失败');
  }
};

const handleLoudnessChange = async (value: LoudnessTarget | null): Promise<void> => {
  if (!value || value === exportConfig.value.defaultLoudness) return;
  try {
    await updateExportConfig({ defaultLoudness: value });
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '保存响度目标失败');
  }
};

const handleLrcSubtitleToggle = async (enabled: boolean): Promise<void> => {
  try {
    await updateExportConfig({ exportLrcSubtitle: enabled });
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '保存字幕设置失败');
  }
};

const handleClearCache = async (): Promise<void> => {
  const revision = cacheRevision.value;
  const confirmed = await confirmDialog({
    title: '清理临时音频缓存',
    message: `预计释放 ${formattedCacheSize.value} 的内置试听缓存。工程、剧本原稿、参考干声、已入库素材和成片将完整保留。`,

    confirmText: '确认清理',
  });
  if (!confirmed) return;

  try {
    const freed = await clearAudioCache(revision);
    toast.success(`已清理 ${formatStorageSize(freed)} 临时缓存`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '缓存清理失败，请重试');
  }
};

const runStartupCheck = async (): Promise<void> => {
  await refreshLocal();
  openStartupCheck();
};

const handleCheckUpdates = (): void => {
  void checkForUpdates();
};

const focusActiveTab = (): void => {
  tabRefs.value?.find((item) => item.tabIndex === 0)?.focus();
};

watch(globalProxyUrl, (next) => {
  proxyDraft.value = next;
});

watch(
  settingsTab,
  () => {
    proxyDraft.value = globalProxyUrl.value;
    if (settingsTab.value === 'storage' || settingsTab.value === 'about') void refreshLocal();
    isBrowsingPresets.value = false;
    resetUpdateCheck();
    focusActiveTab();
  },
  { flush: 'post' }
);

onMounted(() => {
  window.addEventListener('keydown', handleEscape);
  if (loadStatus.value === 'ready' && (settingsTab.value === 'storage' || settingsTab.value === 'about'))
    void refreshLocal();
  else void ensureLoaded();
  void loadAppRuntimeInfo();
  focusActiveTab();
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleEscape);
  resolveConfirmation(false);
  notice.value.message = '';
  resetUpdateCheck();
  if (triggerElement instanceof HTMLElement && triggerElement.isConnected) {
    triggerElement.focus({ preventScroll: true });
  }
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
