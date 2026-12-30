import type { ComputedRef, Ref } from 'vue';
import type { ManuscriptPlan } from '@soundripple/shared';
import type { COVER_PRESETS } from '@/constants';

/**
 * 与内置封面注册表保持一致。
 */
export type CoverPreset = keyof typeof COVER_PRESETS;

/**
 * 内置封面按作品名排版，上传封面只显示裁剪后的本地图片。
 */
export type DramaCover = CoverPreset | Blob;

/**
 * 新建或编辑作品，以及作品内的两种原稿操作。
 */
export type CreationMode = 'new' | 'book' | 'single';

/**
 * 创作日历使用本地日期作为键，数值代表当日编辑次数。
 */
export type CreationActivity = Readonly<Record<string, number>>;

/**
 * 每集原稿独立保留，试听时长不代表已完成制作。
 */
export interface DramaEpisode {
  /**
   * 侧栏和工作台共用的单集标识。
   */
  id: string;
  /**
   * 带集序的展示标题。
   */
  episodeTitle: string;
  /**
   * 已有试听片段秒数。
   */
  duration?: number;
  /**
   * 当前版本的原稿。
   */
  script?: string;
}

/**
 * 当前作品的角色资料，音色由音色库统一管理。
 */
export interface DramaCharacter {
  /**
   * 角色标识，名称修改后仍保留。
   */
  id: string;
  /**
   * 角色名称。
   */
  name: string;
  /**
   * 作品内的角色类型，同一部作品可有多位主角。
   */
  role: 'lead' | 'supporting';
  /**
   * 音色库中的稳定标识，可由不同作品和角色共同引用。
   */
  voiceId: string;
  /**
   * 可选的人物简介。
   */
  description: string;
}

/**
 * 工作区作品。整本原稿单独保留，确认分集前不计入剧集。
 */
export interface Drama {
  /**
   * 作品标识，支持同名作品独立编辑。
   */
  id: string;
  /**
   * 作品名称。
   */
  dramaTitle: string;
  /**
   * 当前选中的方形封面。
   */
  cover: DramaCover;
  /**
   * 列表按编辑顺序提供，文案仅用于展示。
   */
  edited: string;
  /**
   * 按集序排列，编辑其中一集不会改变顺序。
   */
  episodes: readonly DramaEpisode[];
  /**
   * 供最近创作定位的单集标识。
   */
  latestId?: string;
  /**
   * 实际编辑单集的时间，独立于封面和目录变更。
   */
  latestAt?: number;
  /**
   * 整本导入保留的原稿，包含确认状态。
   */
  manuscript?: BookManuscript;
  /**
   * 仅属于当前作品的角色。
   */
  characters: readonly DramaCharacter[];
  /**
   * 作品独立旁白的音色，不计入普通角色数。
   */
  narratorVoiceId?: string;
}

/**
 * 保存原文件和提取的原文。章节纠错只调整标题在原文中的位置。
 */
export interface BookManuscript {
  /**
   * 仅确认生成时传递去重后的杂讯编号，不更改原始书稿。
   */
  approved?: number[];
  /**
   * 导入时选择的本地文件。
   */
  file: File;
  /**
   * 未经分集或改写的原文。
   */
  text: string;
  /**
   * 按原文顺序排列的标题行起始偏移。
   */
  headings: readonly number[];
  /**
   * 成功生成后锁定标记，避免从导航历史重复生成。
   */
  confirmed: boolean;
}

/**
 * 从原文位置派生的章节预览。
 */
export interface BookChapter {
  /**
   * 标题行在原稿中的起点。
   */
  start: number;
  /**
   * 原著标题，保留原有的章节编号。
   */
  title: string;
  /**
   * 原稿中该标题之后、下一标题之前的正文。
   */
  script: string;
}

/**
 * 目录与正文共用的章节信息。
 */
interface ChapterPreview extends BookChapter {
  /**
   * 正文字数，不计入章名和空白。
   */
  count: number;
}

/**
 * 章节确认和生成后的只读回看共用同一份目录。
 */
export interface ChapterReviewState {
  /**
   * 本次预览中明确略过的候选编号。
   */
  approved: Ref<number[]>;
  /**
   * 根据当前目录和已批准的候选计算出的正文。
   */
  plan: ComputedRef<ManuscriptPlan | undefined>;
  /**
   * 当前章预览中略过的非空原文行。
   */
  skipped: ComputedRef<string[]>;
  /**
   * 按路由定位的作品。
   */
  drama: ComputedRef<Drama | undefined>;
  /**
   * 当前作品保留的整本原稿。
   */
  book: ComputedRef<BookManuscript | undefined>;
  /**
   * 只过滤目录的关键词。
   */
  keyword: Ref<string>;
  /**
   * 是否主动切换到原稿全文。
   */
  fullText: Ref<boolean>;
  /**
   * 是否打开补标窗口。
   */
  picking: Ref<boolean>;
  /**
   * 是否等待撤销当前章标题标记。
   */
  removing: Ref<boolean>;
  /**
   * 是否正在核对生成范围。
   */
  confirming: Ref<boolean>;
  /**
   * 原稿顺序的完整目录。
   */
  chapters: ComputedRef<ChapterPreview[]>;
  /**
   * 搜索命中的目录项。
   */
  filtered: ComputedRef<ChapterPreview[]>;
  /**
   * 当前章节在完整目录中的下标。
   */
  position: ComputedRef<number>;
  /**
   * 无标题时没有当前章节。
   */
  current: ComputedRef<ChapterPreview | undefined>;
  /**
   * 当前显示的章节，未指定时回退到原稿全文。
   */
  preview: ComputedRef<ChapterPreview | undefined>;
  /**
   * 第一处缺少正文的标题。
   */
  firstEmpty: ComputedRef<ChapterPreview | undefined>;
  /**
   * 不生成剧集的首章前内容。
   */
  prefix: ComputedRef<string | undefined>;
  /**
   * 原稿字数，不含空白。
   */
  total: ComputedRef<string | undefined>;
  /**
   * 按行首位置定位章节。
   */
  handleSelect: (start: number) => void;
  /**
   * 添加或撤销原稿行的章节标记。
   */
  handleMark: (start: number, add: boolean) => void;
  /**
   * 保留目录并返回作品。
   */
  handleBack: () => void;
  /**
   * 生成剧集，锁定本次目录。
   */
  handleConfirm: () => void;
}
