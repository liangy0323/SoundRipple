/**
 * 仅预览 Word 主文档正文，跳过图片、附件和外部链接资源。
 */
export const readDocx = async (file: File): Promise<{ text: string; outline: Map<number, number> }> => {
  const { unzipSync } = await import('fflate');
  const path = 'word/document.xml';
  const archive = new Uint8Array(await file.arrayBuffer());
  // 限制预览时解压的 XML 大小，避免异常文件耗尽渲染进程内存。
  const parts = unzipSync(archive, {
    filter: (entry) => entry.name === path && entry.originalSize <= 32 * 1024 * 1024,
  });
  const body = parts[path];
  if (!body) throw new Error('无法读取 Word 正文');

  const source = new TextDecoder('utf-8', { fatal: true }).decode(body);
  if (source.includes('<!DOCTYPE')) throw new Error('Word 正文格式异常');
  const xml = new DOMParser().parseFromString(source, 'application/xml');
  if (xml.documentElement.localName !== 'document' || xml.querySelector('parsererror')) {
    throw new Error('Word 正文格式异常');
  }

  const paragraphs = xml.getElementsByTagNameNS(xml.documentElement.namespaceURI, 'p');
  const outline = new Map<number, number>();
  let offset = 0;
  const text = Array.from(paragraphs, (paragraph) => {
    const style = paragraph.querySelector('pStyle')?.getAttributeNS(xml.documentElement.namespaceURI, 'val');
    const level = paragraph.querySelector('outlineLvl')?.getAttributeNS(xml.documentElement.namespaceURI, 'val');
    const depth = level != null ? Number(level) + 1 : Number(style?.match(/^(?:Heading|标题)\s*([1-6])$/i)?.[1]);
    if (depth >= 1 && depth <= 6) outline.set(offset, depth);
    const line = Array.from(paragraph.querySelectorAll('t, tab, br, cr'), (node) => {
      if (node.localName === 't') return node.textContent;
      return node.localName === 'tab' ? '\t' : '\n';
    }).join('');
    offset += line.length + 1;
    return line;
  }).join('\n');
  return { text, outline };
};
