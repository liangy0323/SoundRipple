/**
 * 章节确认页与数据库共用的分章结果。只切分章节边界。
 */
export interface ManuscriptPlan {
  /**
   * start 为章名在原稿中的 UTF-16 位置，script 为不包含章名的待制作正文。
   */
  chapters: { start: number; script: string }[];
}
