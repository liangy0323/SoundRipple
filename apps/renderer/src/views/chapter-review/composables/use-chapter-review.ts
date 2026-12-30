import { useStudioStore } from '@/stores';
import { confirmChapters, detectHeadings, paginateManuscript, readChapters } from '@/utils';
import type { ChapterReviewState } from '@/types';

/**
 * 原稿中的行首偏移是章节的稳定标识。校正目录只更新标记，原稿始终只读。
 */
export const useChapterReview = (): ChapterReviewState => {
  const route = useRoute();
  const router = useRouter();
  const studio = useStudioStore();
  const { dramas } = storeToRefs(studio);
  const drama = computed(() => dramas.value.find((item) => item.id === route.params.dramaId));
  const book = computed(() => drama.value?.manuscript);
  const keyword = ref('');
  const selected = ref<number>();
  const fullText = ref(false);
  const picking = ref(false);
  const removing = ref(false);
  const confirming = ref(false);
  const chapters = computed(() =>
    book.value
      ? readChapters(book.value).map((chapter) => ({
          ...chapter,
          count: chapter.script.replace(/\s/g, '').length,
        }))
      : []
  );
  const filtered = computed(() => {
    const query = keyword.value.trim().toLowerCase();
    return chapters.value.filter(({ title }) => title.toLowerCase().includes(query));
  });
  const position = computed(() =>
    Math.max(
      0,
      chapters.value.findIndex(({ start }) => start === selected.value)
    )
  );
  const current = computed(() => chapters.value[position.value]);
  const preview = computed(() => (fullText.value ? undefined : current.value));
  const page = ref(1);
  const pages = computed(() => paginateManuscript(preview.value?.script ?? book.value?.text ?? ''));

  watch([book, preview], () => {
    page.value = 1;
  });

  const handlePageChange = (event: Event): void => {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return;
    const target = input.valueAsNumber;
    if (Number.isInteger(target)) page.value = Math.max(1, Math.min(target, pages.value.length));
    input.value = String(page.value);
  };

  const firstEmpty = computed(() => chapters.value.find(({ count }) => !count));
  const prefix = computed(() => book.value?.text.slice(0, book.value.headings[0]).trim());
  const text = computed(() => book.value?.text);
  const detected = computed(() => (text.value && !book.value?.confirmed ? detectHeadings(text.value) : []));
  const missing = computed(() => {
    const existing = new Set(book.value?.headings);
    return detected.value.filter((start) => !existing.has(start));
  });
  /** 仅在用户选择补全后追加缺失的标记，保留手工标注。 */
  const handleComplete = async (): Promise<void> => {
    const item = drama.value;
    const source = item?.manuscript;
    if (!item || !source || source.confirmed || !missing.value.length) return;
    const headings = [...source.headings, ...missing.value].sort((a, b) => a - b);
    if (await studio.updateDrama({ ...item, manuscript: { ...source, headings } })) keyword.value = '';
  };
  const total = computed(() => text.value?.replace(/\s/g, '').length.toLocaleString());

  /**
   * 章节翻页始终遵循原作顺序，保证当前章节在目录内可见。
   */
  const handleSelect = (start: number): void => {
    if (!filtered.value.some((item) => item.start === start)) keyword.value = '';
    fullText.value = false;
    selected.value = start;
  };

  /**
   * 新增或撤销标题标记，不改已有剧集。
   */
  const handleMark = async (start: number, add: boolean): Promise<void> => {
    const item = drama.value;
    const source = item?.manuscript;
    if (!item || !source || source.confirmed) return;
    const headings = add
      ? [...source.headings, start].sort((a, b) => a - b)
      : source.headings.filter((offset) => offset !== start);
    const target = add ? start : headings[Math.max(0, position.value - 1)];
    if (!(await studio.updateDrama({ ...item, manuscript: { ...source, headings } }))) return;
    keyword.value = '';
    if (target !== undefined) handleSelect(target);
    picking.value = removing.value = false;
  };

  /**
   * 退出时已校正的目录仍保留在所属作品中。
   */
  const handleBack = (): void => {
    void router.replace({ name: 'drama-detail', params: { dramaId: route.params.dramaId } });
  };

  /**
   * 只有最终确认才写入剧集。
   */
  const handleConfirm = async (): Promise<void> => {
    const result = drama.value && confirmChapters(drama.value);
    if (!result) return;
    if (!(await studio.updateDrama(result))) return;
    confirming.value = false;
    handleBack();
  };

  watch(
    () => route.params.dramaId,
    () => {
      keyword.value = '';
      selected.value = undefined;
      fullText.value = picking.value = removing.value = confirming.value = false;
    }
  );

  return {
    drama,
    book,
    missing,
    handleComplete,
    keyword,
    fullText,
    picking,
    removing,
    confirming,
    chapters,
    filtered,
    position,
    current,
    preview,
    page,
    pages,
    handlePageChange,
    firstEmpty,
    prefix,
    total,
    handleSelect,
    handleMark,
    handleBack,
    handleConfirm,
  };
};
