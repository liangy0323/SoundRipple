import type { Ref } from 'vue';

/**
 * 为本地音频或图片生成临时地址，切换资源或组件卸载时释放。
 */
export const useObjectUrl = (source: () => Blob | undefined): Ref<string> => {
  const url = ref('');

  watch(
    source,
    (file, _, onCleanup) => {
      const src = file ? URL.createObjectURL(file) : '';
      url.value = src;
      if (src) onCleanup(() => URL.revokeObjectURL(src));
    },
    { immediate: true }
  );

  return url;
};
