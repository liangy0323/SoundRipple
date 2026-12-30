import type { ComputedRef } from 'vue';
import type { Voice } from '@/types';

/** 大目录按屏幕附近的批次挂载。搜索和数量始终使用全量数据。 */
export const useVoiceRows = (
  rows: ComputedRef<readonly Voice[]>
): {
  visible: ComputedRef<readonly Voice[]>;
  handleScroll: (event: Event) => void;
} => {
  const batch = 48;
  const limit = ref(batch);
  const visible = computed(() => rows.value.slice(0, limit.value));

  const handleScroll = (event: Event): void => {
    const element = event.currentTarget as HTMLElement;
    if (limit.value < rows.value.length && element.scrollHeight - element.scrollTop - element.clientHeight < 700)
      limit.value += batch;
  };

  watch(rows, () => {
    limit.value = batch;
  });
  return { visible, handleScroll };
};
