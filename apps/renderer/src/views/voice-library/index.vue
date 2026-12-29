<template>
  <section class="page page-voice-library" aria-label="我的音色">
    <sound-empty v-if="route.params.voiceId && !editing" class="page__body" title="找不到该音色">
      <base-button variant="ghost" @click="router.replace({ name: 'voices' })">返回音色库</base-button>
    </sound-empty>
    <base-scrollbar v-else-if="route.name === 'voice-clone'">
      <router-view :key="route.path" :voice="editing" @close="router.back()" @save="save" />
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
      </header>
      <div class="page-voice-library__tools">
        <p class="page-voice-library__hint">
          <base-icon icon="Info" :size="14" />
          {{
            source === 'system'
              ? '系统音色可用于旁白和角色配音。'
              : '标有「演示」的音色仅供本次会话预览，不能绑定角色。导入的音频可回放原声。'
          }}
        </p>
        <div class="page-voice-library__filters">
          <base-select v-model="age" class="page-voice-library__filter" :options="ageOptions" aria-label="筛选年龄" />
          <base-select
            v-model="gender"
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
            placeholder="搜索音色名称、描述"
            aria-label="搜索音色"
          />
          <base-button icon="RotateCcw" @click="reset">重置</base-button>
        </div>
      </div>
      <div :id="panelId" class="page__body" role="tabpanel" :aria-labelledby="panelId + '-' + source">
        <base-scrollbar v-if="rows.length" :key="source">
          <ul class="page-voice-library__grid">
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
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import VoicePlayer from '@/components/business/voice-player/index.vue';
import { useVoiceLibrary } from './composables/use-voice-library';
import { useStudioStore } from '@/stores';
import type { Voice, VoiceWaveSource } from '@/types';

const router = useRouter();
const route = useRoute();
const { voices } = storeToRefs(useStudioStore());
const { source, age, gender, keyword, ageOptions, genderOptions, groups, tabs, rows, reset, save } =
  useVoiceLibrary(voices);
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

const handleClone = (voice?: Voice, close?: () => void): void => {
  close?.();
  current.value = undefined;
  void router.push({ name: 'voice-clone', params: { voiceId: voice?.id ?? null } });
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
  if (current.value && !items.includes(current.value)) current.value = undefined;
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
