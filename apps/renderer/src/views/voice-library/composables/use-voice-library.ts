import { getVoiceFilterOptions, useVoiceFilters } from '@/composables';
import type { Voice, VoiceLibraryState } from '@/types';
import type { Ref } from 'vue';

/**
 * 页签数量统计整库，筛选只影响当前页签的可见列表。
 */
export const useVoiceLibrary = (voices: Ref<readonly Voice[]>): VoiceLibraryState => {
  const source = ref<Voice['source']>('system');
  const groups = computed(() => ({
    system: voices.value.filter((item) => item.source === 'system'),
    clone: voices.value.filter((item) => item.source === 'clone'),
  }));
  const tabs = computed(
    () =>
      [
        { value: 'system', label: '系统音色', count: groups.value.system.length },
        { value: 'clone', label: '音色克隆', count: groups.value.clone.length },
      ] as const
  );
  const active = computed(() => groups.value[source.value]);
  const filters = useVoiceFilters(active);
  const ageOptions = computed(() => getVoiceFilterOptions(active.value, 'age'));
  const genderOptions = computed(() => getVoiceFilterOptions(active.value, 'gender'));

  const save = (voice: Voice): void => {
    voices.value = [voice, ...voices.value.filter((item) => item.id !== voice.id)];
    filters.reset();
  };

  watch(source, filters.reset);

  return { source, ageOptions, genderOptions, groups, tabs, save, ...filters };
};
