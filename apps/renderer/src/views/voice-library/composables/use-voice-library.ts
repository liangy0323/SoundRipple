import { VOICE_AGES, VOICE_GENDERS } from '@/constants';
import type { Voice, VoiceLibraryState } from '@/types';
import type { Ref } from 'vue';

/**
 * 页签数量统计整库，筛选只影响当前页签的可见列表。
 */
export const useVoiceLibrary = (voices: Ref<readonly Voice[]>): VoiceLibraryState => {
  const source = ref<Voice['source']>('system');
  const age = ref('all');
  const gender = ref('all');
  const keyword = ref('');
  const ageOptions = [{ value: 'all', label: '年龄' }, ...VOICE_AGES];
  const genderOptions = [{ value: 'all', label: '性别' }, ...VOICE_GENDERS];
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
  const rows = computed(() => {
    const query = keyword.value.trim().toLowerCase();
    return groups.value[source.value].filter(
      (voice) =>
        (age.value === 'all' || voice.age === age.value) &&
        (gender.value === 'all' || voice.gender === gender.value) &&
        (!query || (voice.name + ' ' + voice.style).toLowerCase().includes(query))
    );
  });

  const reset = (): void => {
    age.value = 'all';
    gender.value = 'all';
    keyword.value = '';
  };

  const save = (voice: Voice): void => {
    voices.value = [voice, ...voices.value.filter((item) => item.id !== voice.id)];
    reset();
  };

  watch(source, reset);

  return { source, age, gender, keyword, ageOptions, genderOptions, groups, tabs, rows, reset, save };
};
