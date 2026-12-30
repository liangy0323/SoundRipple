const decode = (bytes: Uint8Array, encoding: string): string | undefined => {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

/**
 * 先严格读取 UTF-8，失败后才尝试兼容 GBK 的 GB18030。保留原始换行和缩进，
 * 让文件附件与分章偏移分别沿用原始字节和解码后的正文。无法可靠读取时禁止提交。
 */
export const decodeManuscript = (bytes: Uint8Array): string | undefined => {
  const utf8Bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const utf16Bom = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (utf16Bom || bytes.includes(0)) return;

  const text = decode(bytes, 'utf-8') ?? (utf8Bom ? undefined : decode(bytes, 'gb18030'));
  // 已经被错误转码并另存的稿件可能仍是合法 UTF-8。
  if (text?.includes('\uFFFD\uFFFD\uFFFD')) return;
  return text;
};
