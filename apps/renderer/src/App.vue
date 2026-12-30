<template>
  <component :is="preview" v-if="preview" />
  <workspace-setup v-else-if="setup" :status="setup" @ready="initialize" />
  <template v-else-if="ready">
    <router-view v-slot="{ Component }">
      <component :is="Component" v-show="!isSettingsOpen" />
    </router-view>
    <div v-if="isSettingsOpen" class="page settings-window">
      <app-titlebar :is-collapsed="false">
        <template #navigation>
          <img :src="logo" class="settings-window__logo" alt="SoundRipple" />
        </template>
      </app-titlebar>
      <app-settings @close="isSettingsOpen = false" />
    </div>
    <startup-check-dialog @open="isSettingsOpen = true" />
    <base-toast v-model="startupError" tone="danger" />
    <base-toast v-model="studio.masterIssue" tone="warning" />
    <base-toast v-model="jobs.exportIssue" tone="warning" :duration="5500" />
    <storage-progress v-if="settings.storageProgress" :progress="settings.storageProgress" />
    <work-dialog />
    <source-transition />
    <base-dialog v-model="jobs.error" title="后台任务操作未完成">
      请检查本地工作区与原稿版本，再重试本次操作。
      <template #footer><base-button @click="jobs.error = false">知道了</base-button></template>
    </base-dialog>
    <base-dialog v-model="studio.failed" title="未能保存到本地">
      {{
        studio.dirty && !studio.dirty.script.trim()
          ? '请先填写原稿，原有版本仍保留在本地。'
          : '请检查磁盘空间和工作区权限，修改内容后重试。'
      }}
      <template #footer>
        <base-button @click="studio.failed = false">返回</base-button>
        <base-button v-if="studio.dirty" @click="studio.restoreScript">放弃未保存的修改</base-button>
        <base-button
          v-if="studio.dirty?.script.trim()"
          variant="primary"
          @click="
            studio.failed = false;
            studio.flush();
          "
          >重新保存</base-button
        >
      </template>
    </base-dialog>
  </template>
  <main v-else-if="unavailable" class="page">
    <window-controls />
    <sound-empty
      class="page__body"
      title="无法打开本地工作区"
      description="请确认工作盘已连接，原目录可读写。应用不会自动创建空库。"
    >
      <base-button @click="initialize">重试</base-button>
    </sound-empty>
  </main>
</template>

<script setup lang="ts">
import type { StorageStatus } from '@soundripple/shared';
import WorkspaceSetup from '@/layouts/components/app-settings/workspace-setup.vue';
import StorageProgress from '@/layouts/components/app-settings/storage-progress.vue';
import AppTitlebar from '@/layouts/components/app-titlebar/index.vue';
import StartupCheckDialog from '@/components/business/startup-check-dialog/index.vue';
import WindowControls from '@/components/business/window-controls/index.vue';
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import SourceTransition from '@/components/business/source-transition/index.vue';
import WorkDialog from '@/components/business/work-dialog/index.vue';
import { useTheme } from '@/composables';
import { useSettingsStore, useStudioStore, useStudioTasksStore } from '@/stores';
import logo from '@/assets/images/soundripple.svg';

const AppSettings = defineAsyncComponent(() => import('./layouts/components/app-settings/index.vue'));

// 示例只用于显式打开的浏览器预览。桌面开发版与正式版都读取各自的作品库。
const previewMode = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('preview');
const preview =
  process.env.NODE_ENV === 'development' && previewMode === 'components'
    ? defineAsyncComponent(() => import('./views/component-preview/index.vue'))
    : null;

const { themeMode } = useTheme();

const studio = useStudioStore();
const jobs = useStudioTasksStore();
const ready = ref(typeof window === 'undefined');
const unavailable = ref(false);
const setup = shallowRef<StorageStatus>();

const settings = useSettingsStore();
const { isSettingsOpen } = storeToRefs(settings);
const startupError = ref('');

const checkStartup = async (): Promise<void> => {
  if (!window.electronAPI?.settings) return;
  const loaded = await settings.ensureLoaded();
  if (!loaded) {
    startupError.value = settings.loadError;
    return;
  }
  if (
    !isSettingsOpen.value &&
    !settings.snapshot.skipStartupCheck &&
    !settings.isAllEnvironmentReady &&
    !document.querySelector('dialog[open]')
  )
    settings.openStartupCheck();
};

watch(
  () => settings.isStartupCheckOpen,
  (open) => {
    if (!open && !settings.snapshot.skipStartupCheck && settings.loadStatus === 'ready') {
      void settings.updatePreferences({ skipStartupCheck: true }).catch(() => {
        startupError.value = '未能保存跳过选择，下次启动将重新检测。';
      });
    }
  }
);

const initialize = async (): Promise<void> => {
  unavailable.value = false;
  try {
    const status = await window.electronAPI?.settings?.storageStatus();
    if (status && !status.initialized) {
      setup.value = status;
      return;
    }
    setup.value = undefined;
    if (process.env.NODE_ENV === 'development' && !window.electronAPI && previewMode === 'workbench') {
      const examples = await import('./views/component-preview/workbench');
      studio.dramas = examples.previewDramas;
      studio.voices = examples.previewVoices;
      studio.activity = examples.createPreviewActivity();
      examples.seedPreviewSessions(studio);
    } else {
      await studio.initialize();
    }
    ready.value = true;
    void checkStartup();
  } catch {
    setup.value = undefined;
    unavailable.value = true;
  }
};

if (!preview && !ready.value) void initialize();

watchEffect(() => {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = themeMode.value;
});
</script>

<style lang="scss" scoped>
.settings-window {
  background-color: var(--bg-shell);

  &__logo {
    width: 24px;
    height: 24px;
    margin-left: 6px;
  }
}
</style>
