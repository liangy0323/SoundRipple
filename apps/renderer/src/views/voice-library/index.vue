<template>
  <section class="page page-voice-library" aria-label="我的音色">
    <sound-empty v-if="route.params.voiceId && !editing" class="page__body" title="找不到该音色">
      <base-button variant="ghost" @click="router.replace({ name: 'voices' })">返回音色库</base-button>
    </sound-empty>
    <base-scrollbar v-else-if="route.name === 'voice-clone'">
      <router-view
        :key="route.path"
        :voice="editing"
        @close="router.back()"
        @library="handleLibrary"
        @saved="handleLibrary"
      />
    </base-scrollbar>
    <template v-else>
      <header class="page-voice-library__header">
        <div role="tablist" class="page-voice-library__tabs" aria-label="音色分类">
          <button
            v-for="tab in tabs"
            :id="panelId + '-' + tab.value"
            :key="tab.value"
            class="page-voice-library__tab"
            type="button"
            role="tab"
            :tabindex="source === tab.value ? 0 : -1"
            :aria-selected="source === tab.value"
            :aria-controls="panelId"
            @click="source = tab.value"
            @keydown.left.prevent="handleTabKey"
            @keydown.right.prevent="handleTabKey"
          >
            {{ tab.label }}<span>{{ tab.count }}</span>
          </button>
        </div>
        <base-button v-if="source === 'clone'" variant="primary" icon="Mic" @click="handleClone()"
          >克隆音色</base-button
        >
        <base-button
          v-else-if="settings.ark.hasAccessKeys"
          icon="RefreshCw"
          :loading="settings.arkSyncing"
          @click="handleSync"
          >同步音色</base-button
        >
        <base-button v-else icon="Settings2" @click="handleSettings">配置语音服务</base-button>
      </header>
      <div class="page-voice-library__tools">
        <p
          v-if="hint"
          class="page-voice-library__hint"
          :class="{ 'page-voice-library__hint--error': hintError }"
          role="status"
        >
          <base-icon icon="Info" :size="14" />
          {{ hint }}
        </p>
        <div class="page-voice-library__filters">
          <base-select
            v-model="age"
            variant="filter"
            class="page-voice-library__filter"
            :options="ageOptions"
            aria-label="筛选年龄"
          />
          <base-select
            v-model="gender"
            variant="filter"
            class="page-voice-library__filter"
            :options="genderOptions"
            aria-label="筛选性别"
          />
        </div>
        <div class="page-voice-library__search">
          <base-input
            v-model="keyword"
            clearable
            icon="Search"
            placeholder="搜索音色名称、描述或 ID"
            aria-label="搜索音色"
          />
          <base-button icon="RotateCcw" @click="reset">重置</base-button>
        </div>
      </div>
      <div :id="panelId" class="page__body" role="tabpanel" :aria-labelledby="panelId + '-' + source">
        <base-scrollbar
          v-if="rows.length"
          :key="[source, age, gender, keyword].join(':')"
          @scroll.passive="handleScroll"
        >
          <ul class="page-voice-library__grid">
            <li v-for="voice in visible" :key="voice.id" class="voice-card">
              <button
                type="button"
                class="voice-card__body"
                :aria-label="
                  (voice.clone && !voice.clone.available
                    ? '继续处理'
                    : current?.id === voice.id
                      ? '停止试听'
                      : '试听') + voice.name
                "
                :aria-pressed="current?.id === voice.id"
                :disabled="voice.hasSample === false && !voice.clone"
                @click="handleCard(voice)"
              >
                <span class="voice-card__cover">
                  <voice-avatar :src="voice.avatar" :wave="current?.id === voice.id ? wave : undefined">
                    <span v-if="voice.hasSample !== false" class="voice-card__play">
                      <base-icon :icon="current?.id === voice.id ? 'Square' : 'Play'" :size="18" fill="currentColor" />
                    </span>
                  </voice-avatar>
                </span>
                <span class="voice-card__copy">
                  <span class="voice-card__head">
                    <strong :title="voice.name">{{ voice.name }}</strong>
                    <span v-if="voice.clone && !voice.clone.available">
                      <base-spark-loading
                        v-if="isRegistering(voice.clone) && !studio.registrationIssues.has(voice.id)"
                        :size="14"
                        label=""
                      />
                      {{ cloneLabel(voice.clone) }}
                    </span>
                    <span v-else-if="voice.hasSample === false">暂无试听</span>
                    <span v-else-if="voice.preview">演示</span>
                    <span v-else-if="voice.age || voice.gender">{{ voice.age }}{{ voice.gender }}</span>
                  </span>
                  <span class="voice-card__desc" :title="voice.style || voice.id">{{
                    voice.style ||
                    (voice.source === 'system' && voice.name !== voice.id.slice(4) ? voice.id.slice(4) : '')
                  }}</span>
                </span>
              </button>
              <base-popover v-if="voice.source === 'clone'" menu>
                <template #trigger="{ target }">
                  <base-button
                    class="voice-card__more"
                    variant="icon"
                    size="sm"
                    icon="Ellipsis"
                    :aria-label="'更多操作，' + voice.name"
                    :popovertarget="target"
                  />
                </template>
                <template #default="{ close }">
                  <div class="voice-card__menu">
                    <base-button variant="ghost" size="sm" icon="TextPen" @click="handleClone(voice, close)">{{
                      voice.clone && !voice.clone.available ? '继续处理' : '编辑音色'
                    }}</base-button>
                    <base-button
                      class="voice-card__delete"
                      variant="ghost"
                      size="sm"
                      icon="Trash2"
                      @click="confirmDelete(voice, close)"
                      >删除音色</base-button
                    >
                  </div>
                </template>
              </base-popover>
            </li>
          </ul>
        </base-scrollbar>
        <sound-empty
          v-else
          class="page__empty"
          :title="
            groups[source].length ? '没有找到匹配的音色' : source === 'system' ? '暂无系统音色' : '还没有克隆音色'
          "
          :size="184"
        >
          <base-button v-if="groups[source].length" variant="ghost" @click="reset">清空筛选</base-button>
        </sound-empty>
      </div>
    </template>

    <voice-player v-if="current" :key="current.id" v-model:wave="wave" :voice="current" @close="current = undefined" />
    <base-toast v-model="notice" tone="success" />
    <base-dialog v-model="deleting" title="删除克隆音色">
      <template v-if="pending?.clone?.references.length"
        >请先更换以下作品中的配音，再删除「{{ pending.name }}」。
        <p v-for="label in pending.clone.references" :key="label">{{ label }}</p>
      </template>
      <template v-else-if="pending?.clone?.stage === 'registering'">
        上次注册结果未知。请先在原方舟项目核对文件名 {{ pending.id.slice(6) }}（WAV 或 MP3）。
        确认后会再次查询，仅在未找到文件时移除本地录音和记录。若云端稍后出现文件，需在方舟手动清理。
      </template>
      <template v-else>确认删除「{{ pending?.name }}」的方舟音色文件、本地录音和试听？此操作不可撤销。</template>
      <p v-if="deleteError" class="base-field-error" role="alert">{{ deleteError }}</p>
      <template #footer>
        <base-button @click="deleting = false">取消</base-button>
        <base-button
          v-if="!pending?.clone?.references.length"
          variant="danger"
          :loading="removing"
          @click="handleDelete"
          >{{ pending?.clone?.stage === 'registering' ? '已核对，移除本地记录' : '删除' }}</base-button
        >
      </template>
    </base-dialog>
  </section>
</template>

<script setup lang="ts">
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import VoicePlayer from '@/components/business/voice-player/index.vue';
import { useVoiceLibrary } from './composables/use-voice-library';
import { useSettingsStore, useStudioStore } from '@/stores';
import { isRegistering, useVoiceRows } from '@/composables';
import type { CloneSummary } from '@soundripple/shared';
import type { Voice, VoiceWaveSource } from '@/types';

const router = useRouter();
const route = useRoute();
const studio = useStudioStore();
const settings = useSettingsStore();
const { voices } = storeToRefs(studio);
const { source, age, gender, keyword, ageOptions, genderOptions, groups, tabs, rows, reset } = useVoiceLibrary(voices);
const { visible, handleScroll } = useVoiceRows(rows);
const hintError = computed(() =>
  source.value === 'system' ? studio.catalogError || settings.arkSyncError : studio.cloneError
);
const hint = computed(() => {
  if (source.value === 'clone') return hintError.value;
  if (settings.arkSyncing)
    return studio.needsProfile ? '正在补齐火山音色名称和分类，已有试听仍可播放。' : '正在同步火山内置音色…';
  if (hintError.value) return hintError.value;
  if (!settings.ark.hasAccessKeys) return '在语音服务中配置火山方舟并同步内置音色。';
  if (!groups.value.system.length) return '点击同步音色，获取火山官方目录与试听。';
  return '';
});

const handleSettings = (): void => {
  settings.settingsTab = 'speech';
  settings.isSettingsOpen = true;
};

const handleSync = async (): Promise<void> => {
  if (studio.catalogError) await studio.refreshSpeakers();
  else await settings.syncArkCatalog(true);
};

onMounted(() => {
  if (route.name !== 'voice-clone') void settings.ensureSpeakerProfiles();
});
watch(source, (value) => {
  if (value === 'system') void settings.ensureSpeakerProfiles();
  else void studio.cloneAction({ action: 'list' });
});
watch(
  () => settings.isSettingsOpen,
  (open) => {
    if (open) current.value = undefined;
  }
);

const panelId = useId();
const current = shallowRef<Voice>();
const wave = shallowRef<VoiceWaveSource>();
const pending = shallowRef<Voice>();
const deleting = ref(false);

const editing = computed(() => groups.value.clone.find((voice) => voice.id === route.params.voiceId));

const handleTabKey = (): void => {
  source.value = source.value === 'system' ? 'clone' : 'system';
  document.getElementById(panelId + '-' + source.value)?.focus();
};

const notice = ref('');
let fromLibrary = false;

const handleLibrary = (name?: string): void => {
  reset();
  source.value = 'clone';
  if (name) notice.value = '「' + name + '」已保存到我的音色';
  if (fromLibrary) router.back();
  else void router.replace({ name: 'voices' });
};

const handleClone = (voice?: Voice, close?: () => void): void => {
  fromLibrary = true;
  close?.();
  current.value = undefined;
  void router.push({ name: 'voice-clone', params: { voiceId: voice?.id ?? null } });
};

const cloneLabel = (item: CloneSummary): string => {
  if (studio.registrationIssues.has(item.id)) return '查询中断';
  if (item.busy) return isRegistering(item) ? '注册中' : '处理中';
  if (!item.sameAccount) return '待核对项目';
  return {
    registering: '确认中',
    processing: '注册中',
    ready: '待试听',
    generating: '待核账',
    trial: '待保存',
    failed: '注册失败',
    download: '待下载',
    saved: '已保存',
    deleting: '云端待清理',
    removed: '本地待清理',
  }[item.stage];
};

const handleCard = (voice: Voice): void => {
  if (voice.clone && !voice.clone.available) return handleClone(voice);
  current.value = current.value?.id === voice.id ? undefined : voice;
};

const removing = ref(false);
const deleteError = ref('');

const confirmDelete = (voice: Voice, close: () => void): void => {
  close();
  current.value = undefined;
  deleteError.value = '';
  pending.value = voice;
  deleting.value = true;
};

const handleDelete = async (): Promise<void> => {
  if (!pending.value || removing.value) return;
  removing.value = true;
  const result = await studio.cloneAction({ action: 'remove', id: pending.value.id, confirmed: true });
  removing.value = false;
  deleteError.value = result.error ?? '';
  if (!deleteError.value) {
    deleting.value = false;
    pending.value = undefined;
  }
};

watch(
  () => route.name,
  (name) => {
    if (name === 'voice-clone') {
      source.value = 'clone';
      current.value = undefined;
    }
  },
  { immediate: true }
);

watch(rows, (items) => {
  if (current.value) current.value = items.find((item) => item.id === current.value?.id);
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
