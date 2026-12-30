/**
 * 章节确认页与数据库共用的清洗结果。原稿与目录不受清洗影响。
 */
export interface ManuscriptPlan {
  /**
   * start 为章名在原稿中的 UTF-16 位置，script 为不包含章名的待制作正文。
   */
  chapters: { start: number; script: string }[];
  /**
   * 全书实际略过的非空行数，重复水印按出现次数计。
   */
  removed: number;
  /**
   * 需要复核的独立短行。去除首尾空白后按原稿顺序去重，下标即复核编号。
   */
  candidates: string[];
}
