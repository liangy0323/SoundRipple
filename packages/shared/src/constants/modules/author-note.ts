// 仅识别有署头且明确向读者求票、求收藏的篇末附言。普通便条、署名和人物姓名不作判断依据。
const HEADING = /^(?:p\.?\s*s\.?|作者有话说|作者的话|作者附言|作者说)\s*[：:]/iu;
const PROMOTION =
  /求(?:推荐票|推荐(?=求|[！!，,。\s]|$)|收藏|月票|订阅|打赏|书评)|(?:新书|本书).{0,30}(?:投票|推荐票|收藏|书评)/u;
const DIVIDER = /^[-—_=*＊]{3,}$/u;

/**
 * 返回章末独立附言所在的原始行。单纯谈到更新或书友的短行只参与整本复核。
 */
export const inspectAuthorNote = (source: string): { offset: number; line: string; promotion: boolean } | undefined => {
  let text = source.trimEnd();
  // 仅回看末行与紧邻分隔线的上一行，避免整章反复扫描。
  for (let i = 0; i < 2; i++) {
    const start = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r')) + 1;
    if (!start) return;
    const line = text.slice(start).trimStart();
    const before = text.slice(0, start).trimEnd();
    if (!before) return;
    if (DIVIDER.test(line)) {
      text = before;
      continue;
    }
    const bracket = line.startsWith('（') || line.startsWith('(');
    if (bracket && !/^[（(][^）)]+[）)]$/u.test(line)) return;
    const content = bracket ? line.slice(1, -1).trim() : line;
    if (!HEADING.test(content)) return;
    if (/[：:“「『"]$/u.test(before) || /[“”「」『』"]/u.test(content)) return;
    const promotion = PROMOTION.test(content);
    if (!promotion && (line.length > 320 || !/读者|书友|加更|断更|更新|投票|催更|粉丝群/u.test(content))) return;
    return { offset: start, line, promotion };
  }
};

/**
 * 编导仅略过确定的推广附言。保留行首缩进的原始位置，末尾分隔线一起排除。
 */
export const findAuthorNote = (source: string): { start: number; end: number; reason: 'author-note' } | undefined => {
  const note = inspectAuthorNote(source);
  if (!note?.promotion) return;
  return { start: source.indexOf(note.line, note.offset), end: source.length, reason: 'author-note' };
};
