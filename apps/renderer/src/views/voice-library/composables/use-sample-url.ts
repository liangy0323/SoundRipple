import type { Ref } from 'vue';

/**
 * 只为当前试听的文件创建本地地址，切换文件、关闭弹窗或离开页面时释放。
 */
export const useSampleUrl = (sample: () => File | undefined): Ref<string> => {
  const url = ref('');

  watch(
    sample,
    (file, _, onCleanup) => {
      const src = file ? URL.createObjectURL(file) : '';
      url.value = src;
      if (src) onCleanup(() => URL.revokeObjectURL(src));
    },
    { immediate: true }
  );

  return url;
};
