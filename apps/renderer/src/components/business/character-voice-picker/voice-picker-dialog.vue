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
          <voice-preview-avatar class="voice-picker__preview" :voice="voice" />
          <button
            type="button"
            class="voice-picker__select"
            :aria-pressed="voice.id === voiceId"
            @click="handleSelect(voice.id)"
          >
            <span class="voice-picker__details">
              <span>
                <strong>{{ voice.name }}</strong> {{ voice.age }}{{ voice.gender }}
                <span v-if="voice.hasSample === false"> · 暂无试听</span>
              </span>
              <span>{{ voice.style || (voice.id.startsWith('ark:') ? voice.id.slice(4) : '') }}</span>
            </span>
            <base-icon v-if="voice.id === voiceId" icon="Check" />
          </button>
        </div>
      </base-scrollbar>
      <sound-empty
        v-else
        class="page__empty"
        :size="140"
        :title="filtered ? '没有找到匹配的音色' : '暂无可用音色'"
        :description="emptyHint"
      />
    </div>
    <voice-preview-player v-if="current" class="voice-picker__player" />
    <p v-else class="voice-picker__hint">点击头像试听，点击名称选择。同一音色可用于多个角色。</p>
  </base-dialog>
</template>

<script setup lang="ts">
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import VoicePreviewAvatar from './voice-preview-avatar.vue';
import VoicePreviewPlayer from './voice-preview-player.vue';
import { getVoiceFilterOptions, useVoiceFilters, useVoicePreview, useVoiceRows } from '@/composables';
import { useSettingsStore, useStudioStore } from '@/stores';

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
  /**
   * 本角色原本绑定的音色版本已失效，换声时排除同一标识。
   */
  unavailableId?: string;
}

const props = withDefaults(defineProps<Props>(), { title: '选择配音音色' });

const { current, stop } = useVoicePreview();
const settings = useSettingsStore();
const { availableVoices, voices: library } = storeToRefs(useStudioStore());
const sources = [
  { label: '系统音色', value: 'system' },
  { label: '克隆音色', value: 'clone' },
];
const source = ref('system');

const canSelect = (id: string): boolean => id !== props.unavailableId && availableVoices.value.has(id);
const voices = computed(() =>
  open.value ? library.value.filter((voice) => voice.source === source.value && canSelect(voice.id)) : []
);
const { age, gender, keyword, rows, reset } = useVoiceFilters(voices);
const { visible, handleScroll } = useVoiceRows(rows);
const filtered = computed(() => age.value !== 'all' || gender.value !== 'all' || !!keyword.value.trim());

const ageOptions = computed(() => getVoiceFilterOptions(voices.value, 'age'));
const genderOptions = computed(() => getVoiceFilterOptions(voices.value, 'gender'));
const emptyHint = computed(() => {
  if (filtered.value) return '换个关键词或重置筛选条件。';
  if (props.unavailableId && availableVoices.value.get(props.unavailableId)?.source === source.value)
    return '原音色版本已失效，请切换音色来源或前往「我的音色」添加新音色。';
  return source.value === 'system' ? '请先在「我的音色」中同步系统音色。' : '在「我的音色」中保存克隆音色后即可选用。';
});

const handleSelect = (id: string): void => {
  if (!open.value || !canSelect(id)) return;
  voiceId.value = id;
  open.value = false;
};

watch(
  open,
  (visible) => {
    if (!visible) {
      stop();
      return;
    }
    void settings.ensureSpeakerProfiles();
    source.value = availableVoices.value.get(voiceId.value)?.source ?? 'system';
    reset();
  },
  { immediate: true }
);

watch(source, reset);
</script>

<style lang="scss" src="./voice-picker-dialog.scss" scoped></style>
