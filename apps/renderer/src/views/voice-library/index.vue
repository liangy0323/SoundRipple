<template>
  <section class="voice-library" aria-label="我的音色">
    <clone-studio v-if="cloning" :voice="editing" @close="closeStudio" @save="save" />
    <div v-else class="voice-library__body">
      <header class="voice-library__header">
        <div role="tablist" class="voice-library__tabs" aria-label="音色分类">
          <button
            v-for="tab in tabs"
            :id="panelId + '-' + tab.value"
            :key="tab.value"
            class="voice-library__tab"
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
      </header>
      <div :id="panelId" role="tabpanel" :aria-labelledby="panelId + '-' + source">
        <p class="voice-library__hint">
          <base-icon icon="Info" :size="14" />
          {{
            source === 'system'
              ? '系统音色可用于旁白和角色配音。'
              : '演示音色仅在本次会话中保留，不能用于作品。导入的音频可回放原声。'
          }}
        </p>
        <div class="voice-library__tools">
          <div class="voice-library__filters">
            <base-select v-model="age" class="voice-library__filter" :options="ageOptions" aria-label="筛选年龄" />
            <base-select
              v-model="gender"
              class="voice-library__filter"
              :options="genderOptions"
              aria-label="筛选性别"
            />
          </div>
          <div class="voice-library__search">
            <base-input
              v-model="keyword"
              clearable
              icon="Search"
              placeholder="搜索音色名称、描述"
              aria-label="搜索音色"
            />
            <base-button icon="RotateCcw" @click="reset">重置</base-button>
          </div>
        </div>
        <ul v-if="rows.length" class="voice-library__grid">
          <li v-for="voice in rows" :key="voice.id" class="voice-card">
            <button
              type="button"
              class="voice-card__body"
              :aria-label="(current?.id === voice.id ? '停止试听' : voice.sample ? '回放原声' : '试听') + voice.name"
              :aria-pressed="current?.id === voice.id"
              @click="current = current?.id === voice.id ? undefined : voice"
            >
              <span class="voice-card__cover">
                <voice-avatar :src="voice.avatar" :wave="current?.id === voice.id ? wave : undefined">
                  <span class="voice-card__play">
                    <base-icon :icon="current?.id === voice.id ? 'Square' : 'Play'" :size="18" fill="currentColor" />
                  </span>
                </voice-avatar>
              </span>
              <span class="voice-card__copy">
                <span class="voice-card__head">
                  <strong :title="voice.name">{{ voice.name }}</strong>
                  <span v-if="voice.preview">演示</span>
                  <span v-else-if="voice.age || voice.gender">{{ voice.age }}{{ voice.gender }}</span>
                </span>
                <span class="voice-card__desc" :title="voice.style">{{ voice.style }}</span>
              </span>
            </button>
            <base-popover v-if="voice.source === 'clone'">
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
                <base-button variant="ghost" icon="Settings2" size="sm" @click="handleClone(voice, close)"
                  >编辑音色</base-button
                >
                <base-button variant="ghost" icon="Trash2" size="sm" @click="confirmDelete(voice, close)"
                  >删除音色</base-button
                >
              </template>
            </base-popover>
          </li>
        </ul>
        <div v-else class="voice-library__empty">
          <base-icon icon="AudioLines" :size="32" />
          <template v-if="groups[source].length">
            <strong>没有找到匹配的音色</strong>
            <base-button variant="ghost" @click="reset">清空筛选</base-button>
          </template>
          <strong v-else>{{ source === 'system' ? '暂无系统音色' : '还没有克隆音色' }}</strong>
        </div>
      </div>
    </div>

    <voice-player v-if="current" :key="current.id" v-model:wave="wave" :voice="current" @close="current = undefined" />
    <base-dialog v-model="deleting" title="删除演示音色">
      确定从本次会话移除「{{ pending?.name }}」吗？此操作不会删除方舟文件。
      <template #footer>
        <base-button @click="deleting = false">取消</base-button>
        <base-button variant="danger" @click="handleDelete">删除</base-button>
      </template>
    </base-dialog>
  </section>
</template>

<script setup lang="ts">
import CloneStudio from './components/clone-studio/index.vue';
import VoiceAvatar from './components/voice-avatar/index.vue';
import VoicePlayer from './components/voice-player/index.vue';
import { useVoiceLibrary } from './composables/use-voice-library';
import type { Voice, VoiceWaveSource } from '@/types';

const voices = defineModel<readonly Voice[]>({ required: true });
const { source, age, gender, keyword, ageOptions, genderOptions, groups, tabs, rows, reset, save } =
  useVoiceLibrary(voices);
const panelId = useId();
const current = shallowRef<Voice>();
const wave = shallowRef<VoiceWaveSource>();
const editing = shallowRef<Voice>();
const pending = shallowRef<Voice>();
const cloning = ref(false);
const deleting = ref(false);

const handleTabKey = (): void => {
  source.value = source.value === 'system' ? 'clone' : 'system';
  document.getElementById(panelId + '-' + source.value)?.focus();
};

const handleClone = (voice?: Voice, close?: () => void): void => {
  close?.();
  current.value = undefined;
  editing.value = voice;
  cloning.value = true;
};

const closeStudio = (): void => {
  cloning.value = false;
  editing.value = undefined;
};

const confirmDelete = (voice: Voice, close: () => void): void => {
  close();
  current.value = undefined;
  pending.value = voice;
  deleting.value = true;
};

const handleDelete = (): void => {
  voices.value = voices.value.filter((item) => item.id !== pending.value?.id);
  deleting.value = false;
  pending.value = undefined;
};

watch(rows, (items) => {
  if (current.value && !items.includes(current.value)) current.value = undefined;
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
