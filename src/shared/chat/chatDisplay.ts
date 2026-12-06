const SINGLE_ASTERISK_RE = /(?<!\*)\*(?!\*)([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\*)\*(?!\*)/g;
const PLAIN_ASTERISK_RE = /\*\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*\*|\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*|(?<!\*)\*(?!\*)([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\*)\*(?!\*)/g;

/** Convert single-asterisk action markers (`*action*`) to `（action）`, preserving `**bold**` / `***...***` for inline rendering. */
export function normalizeChatActionText(text: string): string {
  return text.replace(SINGLE_ASTERISK_RE, '（$1）');
}

/** Normalize asterisk markdown to plain display text (for TTS, quotes, clipboard, etc.). */
export function normalizeChatDisplayText(text: string): string {
  return text.replace(PLAIN_ASTERISK_RE, (_, triple, double, single) => {
    if (triple !== undefined) return `（${triple}）`;
    if (double !== undefined) return double;
    return `（${single}）`;
  });
}
