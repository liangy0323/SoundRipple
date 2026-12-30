<template>
  <main class="page workspace-setup">
    <app-titlebar :is-collapsed="false">
      <template #navigation><img :src="logo" width="24" height="24" alt="SoundRipple" /></template>
    </app-titlebar>
    <section class="workspace-setup__body">
      <div class="workspace-setup__panel">
        <img :src="logo" width="44" height="44" alt="" />
        <h1>选择创作空间</h1>
        <p>作品、原稿、音色和成品都将保存在这里。建议选择空间充足的本地磁盘，以后可以在「存储管理」中迁移。</p>
        <div class="workspace-setup__location">
          <base-icon icon="FolderOpen" :size="22" />
          <div>
            <strong>{{ status.installerRoot ? '安装时选择的目录' : '默认工作目录' }}</strong>
            <span>{{ status.installerRoot || status.defaultRoot }}</span>
          </div>
        </div>
        <p v-if="message" class="workspace-setup__error" role="alert">{{ message }}</p>
        <div class="workspace-setup__actions">
          <base-button :disabled="busy" @click="handleChoose('choose')">选择其他目录</base-button>
          <base-button
            variant="primary"
            :loading="busy"
            @click="handleChoose(status.installerRoot ? 'installer' : 'default')"
            >使用此目录</base-button
          >
        </div>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import type { RootChoice, StorageStatus } from '@soundripple/shared';
import AppTitlebar from '../app-titlebar/index.vue';
import { useSettingsStore } from '@/stores';
import logo from '@/assets/images/soundripple.svg';

interface Props {
  status: StorageStatus;
}

interface Emits {
  ready: [];
}

defineProps<Props>();
const emit = defineEmits<Emits>();
const { updateWorkspaceRoot } = useSettingsStore();
const busy = ref(false);
const message = ref('');

const handleChoose = async (choice: RootChoice): Promise<void> => {
  if (busy.value) return;
  busy.value = true;
  message.value = '';
  try {
    if (await updateWorkspaceRoot(choice)) emit('ready');
  } catch (error) {
    message.value = error instanceof Error ? error.message : '请选择其他可写目录。';
  } finally {
    busy.value = false;
  }
};
</script>

<style lang="scss" scoped>
.workspace-setup {
  background: var(--bg-shell);

  &__body {
    display: grid;
    flex: 1;
    place-items: center;
    padding: 24px;
    overflow: auto;
  }

  &__panel {
    width: min(500px, 100%);
    padding: 38px;
    background: var(--bg-workspace);
    border-radius: var(--radius-lg);

    h1 {
      margin: 18px 0 10px;
      font-size: 24px;
    }
    p {
      margin: 0;
      color: var(--text-secondary);
      line-height: 1.8;
    }
    .workspace-setup__error {
      color: var(--status-danger);
    }
  }

  &__location {
    display: flex;
    align-items: center;
    gap: 14px;
    margin: 24px 0;
    padding: 18px;
    background: var(--bg-card);
    border-radius: var(--radius-md);
    color: var(--color-primary);

    strong {
      color: var(--text-primary);
    }
    span {
      display: block;
      margin-top: 6px;
      overflow-wrap: anywhere;
      color: var(--text-secondary);
    }
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 26px;
  }
}
</style>
