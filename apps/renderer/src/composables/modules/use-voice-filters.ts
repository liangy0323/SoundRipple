import type { ComputedRef } from 'vue';
import { VOICE_AGES } from '@/constants';
import type { ControlOption, Voice, VoiceLibraryState } from '@/types';

/**
 * 火山 Gender 示例为「女」，本地克隆资料使用「女声」。仅合并这两组等价标签。
 */
const voiceGender = (value: string): string => value.trim().replace(/^(男|女)声$/, '$1');

/**
 * 选角时从当前来源的完整列表取值。已知年龄只用于排序，不限制接口新增的标签。
 */
export const getVoiceFilterOptions = (voices: readonly Voice[], field: 'age' | 'gender'): ControlOption[] => {
  const values = new Set(voices.map((voice) => (field === 'age' ? voice.age.trim() : voiceGender(voice.gender))));
  values.delete('');
  const options = [{ value: 'all', label: field === 'age' ? '全部年龄' : '全部性别' }];
  if (field === 'age') {
    for (const option of VOICE_AGES) {
      if (values.delete(option.value)) options.push(option);
    }
  }
  return [...options, ...Array.from(values, (label) => ({ value: label, label }))];
};

/**
 * 音色库和选角弹窗各自维护条件，共用筛选逻辑。
 */
export const useVoiceFilters = (
  voices: ComputedRef<readonly Voice[]>
): Pick<VoiceLibraryState, 'age' | 'gender' | 'keyword' | 'rows' | 'reset'> => {
  const age = ref('all');
  const gender = ref('all');
  const keyword = ref('');

  const rows = computed(() => {
    const query = keyword.value.trim().toLowerCase();
    const selectedGender = voiceGender(gender.value);
    return voices.value.filter(
      (voice) =>
        (age.value === 'all' || voice.age.trim() === age.value) &&
        (selectedGender === 'all' || voiceGender(voice.gender) === selectedGender) &&
        (!query || [voice.name, voice.style, voice.id].join(' ').toLowerCase().includes(query))
    );
  });

  const reset = (): void => {
    age.value = 'all';
    gender.value = 'all';
    keyword.value = '';
  };

  return { age, gender, keyword, rows, reset };
};
