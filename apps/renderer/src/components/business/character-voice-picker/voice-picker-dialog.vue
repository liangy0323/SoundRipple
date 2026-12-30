<template>
  <base-dialog v-model="open" :title="props.title" class="voice-picker">
    <div class="voice-picker__tools">
      <base-segmented v-model="source" :options="sources" aria-label="音色来源" />
      <base-input
        v-model="keyword"
        clearable
        icon="Search"
        aria-label="搜索可用音色"
        placeholder="搜索音色名称、描述或 ID"
      />
    </div>
    <div class="voice-picker__filters">
      <base-select
        v-model="age"
        variant="filter"
        :options="ageOptions"
        :disabled="ageOptions.length === 1"
        aria-label="筛选年龄"
      />
      <base-select
        v-model="gender"
        variant="filter"
        :options="genderOptions"
        :disabled="genderOptions.length === 1"
        aria-label="筛选性别"
      />
      <span>{{ rows.length }} 个音色</span>
      <base-button variant="ghost" size="sm" icon="RotateCcw" :disabled="!filtered" @click="reset">重置</base-button>
    </div>
    <div class="voice-picker__list">
      <base-scrollbar v-if="rows.length" @scroll.passive="handleScroll" :key="[source, age, gender, keyword].join(':')">
        <div
          v-for="voice in visible"
          :key="voice.id"
          class="voice-picker__row"
          :class="{ 'voice-picker__row--selected': voice.id === voiceId }"
        >
          <base-button
            variant="icon"
            class="voice-picker__preview"
            :aria-label="(playing === voice ? '停止试听' : '试听') + voice.name"
            :aria-pressed="playing === voice"
            :disabled="voice.hasSample === false"
            @click="playing = playing === voice ? undefined : voice"
          >
            <voice-avatar class="voice-picker__avatar" :src="voice.avatar" :wave="playing === voice ? wave : undefined">
              <span v-if="voice.hasSample !== false" class="voice-picker__play"
                ><base-icon :icon="playing === voice ? 'Pause' : 'Play'" :size="14"
              /></span>
            </voice-avatar>
          </base-button>
          <button
            type="button"
            class="voice-picker__select"
            :aria-pressed="voice.id === voiceId"
            @click="handleSelect(voice.id)"
          >
            <span class="voice-picker__details">
              <span
                ><strong>{{ voice.name }}</strong> {{ voice.age }}{{ voice.gender }}</span
              >
              <span>{{ voice.style || (voice.source === 'system' ? voice.id.slice(4) : '') }}</span>
            </span>
            <base-icon v-if="voice.id === voiceId" icon="Check" />
          </button>
        </div>
      </base-scrollbar>
      <sound-empty v-else class="page__empty" :size="140" :title="filtered ? '没有找到匹配的音色' : '暂无可用音色'" />
    </div>
    <voice-player
      v-if="playing"
      :key="playing.id"
      v-model:wave="wave"
      class="voice-picker__player"
      :voice="playing"
      @close="playing = undefined"
    />
    <p v-else class="voice-picker__hint">点击头像试听，点击名称选择。同一音色可用于多个角色。</p>
  </base-dialog>
</template>

<script setup lang="ts">
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import VoicePlayer from '@/components/business/voice-player/index.vue';
import { getVoiceFilterOptions, useVoiceFilters, useVoiceRows } from '@/composables';
import { useSettingsStore, useStudioStore } from '@/stores';
import type { Voice, VoiceWaveSource } from '@/types';

const voiceId = defineModel<string>({ required: true });

const open = defineModel<boolean>('open', { required: true });

/**
 * 表单内选声与制作台直接换声共用同一个音色列表。
 */
interface Props {
  /**
   * 直接换声时标明目标角色。
   */
  title?: string;
}

const props = withDefaults(defineProps<Props>(), { title: '选择配音音色' });

const settings = useSettingsStore();
const { availableVoices, voices: library } = storeToRefs(useStudioStore());
const sources = [
  { label: '系统音色', value: 'system' },
  { label: '克隆音色', value: 'clone' },
];
const source = ref('system');
const playing = shallowRef<Voice>();
const wave = shallowRef<VoiceWaveSource>();

const voices = computed(() =>
  open.value ? library.value.filter((voice) => !voice.preview && voice.source === source.value) : []
);
const { age, gender, keyword, rows, reset } = useVoiceFilters(voices);
const { visible, handleScroll } = useVoiceRows(rows);
const filtered = computed(() => age.value !== 'all' || gender.value !== 'all' || !!keyword.value.trim());

const ageOptions = computed(() => getVoiceFilterOptions(voices.value, 'age'));
const genderOptions = computed(() => getVoiceFilterOptions(voices.value, 'gender'));

const handleSelect = (id: string): void => {
  voiceId.value = id;
  open.value = false;
};

watch(open, (visible) => {
  if (!visible) {
    playing.value = undefined;
    return;
  }
  void settings.ensureSpeakerProfiles();
  source.value = availableVoices.value.get(voiceId.value)?.source ?? 'system';
  reset();
});

watch(source, reset);

watch(rows, (items) => {
  if (playing.value) playing.value = items.find((item) => item.id === playing.value?.id);
});
</script>

<style lang="scss" src="./voice-picker-dialog.scss" scoped></style>
