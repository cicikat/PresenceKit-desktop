const SINGLE_ASTERISK_RE = /(?<!\*)\*(?!\*)([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\*)\*(?!\*)/g;
const PLAIN_ASTERISK_RE = /\*\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*\*|\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*|(?<!\*)\*(?!\*)([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\*)\*(?!\*)/g;

/** Unescape literal `\n` / `\r\n` and normalize spaced/mismatched `**`/`***` delimiters outside code blocks. */
export function normalizeMarkdownSource(text: string): string {
  const parts = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/(?<!\\)(?<!\*)\*\*\*[ \t]+([^\s*\n](?:[^*\n]*?[^\s*\n])?)[ \t]+(?<!\\)\*\*\*(?!\*)/g, '***$1***')
        .replace(/(?<!\\)(?<!\*)\*\*[ \t]+([^\s*\n](?:[^*\n]*?[^\s*\n])?)[ \t]+(?<!\\)\*\*(?!\*)/g, '**$1**')
        .replace(/(?<!\\)(?<!\*)\*\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\\)\*\*(?!\*)/g, '***$1***')
        .replace(/(?<!\\)(?<!\*)\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\\)\*\*\*(?!\*)/g, '***$1***');
    })
    .join('');
}

/** Convert single-asterisk action markers (`*action*`) to `（action）`, keeping `**bold**` and `***emphasis***` intact. */
export function normalizeChatActionText(text: string): string {
  return text.replace(SINGLE_ASTERISK_RE, '（$1）');
}

/** Normalize single-asterisk actions while leaving fenced/inline code untouched. */
export function normalizeActionOutsideCode(text: string): string {
  const parts = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts.map((part, i) => (i % 2 === 1 ? part : normalizeChatActionText(part))).join('');
}

/** Normalize asterisk markdown to plain display text (for TTS, quotes, clipboard, etc.). */
export function normalizeChatDisplayText(text: string): string {
  return normalizeMarkdownSource(text).replace(PLAIN_ASTERISK_RE, (_, triple, double, single) => {
    if (triple !== undefined) return `（${triple}）`;
    if (double !== undefined) return double;
    return `（${single}）`;
  });
}

/** Strip Markdown syntax for single-line / compact plain-text previews without leaking raw markers. */
export function stripMarkdownSyntax(text: string): string {
  return normalizeChatDisplayText(
    normalizeMarkdownSource(text)
      .replace(/<\/?(?:hl|big|sm)>/g, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/~~([^~\n]+)~~/g, '$1')
      .replace(/__([^\s_\n](?:[^_\n]*?[^\s_\n])?)__/g, '$1')
      .replace(/^\s{0,3}(?:[-*_]\s*){3,}$/gm, '')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s{0,3}(?:>\s?)+/gm, '')
      .replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/gm, '')
      .replace(/^\s*\d+\.\s+(?:\[[ xX]\]\s+)?/gm, ''),
  ).replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
}
