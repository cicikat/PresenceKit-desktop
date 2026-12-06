import type { CSSProperties, ReactNode } from 'react';
import { normalizeChatActionText } from './chatDisplay';

export interface InlineStyleOptions {
  /** Parse <hl>, <big>, <sm> presentation tags. Default: true. */
  allowTags?: boolean;
  /** Convert single-asterisk `*action*` markers to `（action）`. Default: false. */
  normalizeActions?: boolean;
  /** Render single-asterisk `*text*` as italic `<em>`. Default: false. */
  italicSingleAsterisk?: boolean;
}

// Matches <hl>...</hl>, <big>...</big>, <sm>...</sm> (capped at 200 chars) and
// paired **...** / ***...*** (and optionally *...*) with non-whitespace boundaries.
const TAG_OR_ASTERISK_RE = /<(hl|big|sm)>([^<]{0,200})<\/\1>|\*\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*\*|\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*|(?<!\*)\*(?!\*)([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\*)\*(?!\*)/g;
const ASTERISK_ONLY_RE = /\*\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*\*|\*\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*\*|(?<!\*)\*(?!\*)([^\s*\n](?:[^*\n]*?[^\s*\n])?)(?<!\*)\*(?!\*)/g;

const TAG_STYLES: Record<string, CSSProperties> = {
  hl: { color: 'var(--accent, oklch(0.55 0.18 25))', fontWeight: 600 },
  big: { fontSize: '1.18em' },
  sm: { fontSize: '0.85em', opacity: 0.8 },
};

function parseInlineNodes(text: string, allowTags: boolean, normalizeActions: boolean, italicSingle: boolean): ReactNode {
  const re = new RegExp((allowTags ? TAG_OR_ASTERISK_RE : ASTERISK_ONLY_RE).source, 'g');
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(text)) !== null) {
    const tagName = allowTags ? m[1] : undefined;
    const tagBody = allowTags ? m[2] : undefined;
    const triple = allowTags ? m[3] : m[1];
    const double = allowTags ? m[4] : m[2];
    const single = allowTags ? m[5] : m[3];

    if (single !== undefined && !italicSingle) continue;

    if (m.index > lastIndex) {
      parts.push(text.slice(lastIndex, m.index));
    }

    if (tagName !== undefined && tagBody !== undefined) {
      parts.push(
        <span key={key++} style={TAG_STYLES[tagName]}>
          {parseInlineNodes(tagBody, allowTags, normalizeActions, italicSingle)}
        </span>,
      );
    } else if (triple !== undefined) {
      const inner = parseInlineNodes(triple, allowTags, normalizeActions, italicSingle);
      parts.push(
        <strong key={key++}>
          {normalizeActions ? <>（{inner}）</> : <em>{inner}</em>}
        </strong>,
      );
    } else if (double !== undefined) {
      parts.push(
        <strong key={key++}>
          {parseInlineNodes(double, allowTags, normalizeActions, italicSingle)}
        </strong>,
      );
    } else if (single !== undefined) {
      parts.push(
        <em key={key++}>
          {parseInlineNodes(single, allowTags, normalizeActions, italicSingle)}
        </em>,
      );
    }

    lastIndex = re.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  if (parts.length === 0) return text;
  if (parts.every(p => typeof p === 'string')) return text;
  return <>{parts}</>;
}

/**
 * Parse inline style tags and asterisk emphasis from text and return a ReactNode.
 * Only <hl>, <big>, <sm> are treated as HTML-like markup; all other angle-bracket
 * sequences appear as literal text (no dangerouslySetInnerHTML).
 */
export function renderInlineStyled(text: string, options: InlineStyleOptions = {}): ReactNode {
  const allowTags = options.allowTags ?? true;
  const normalizeActions = options.normalizeActions ?? false;
  const italicSingle = options.italicSingleAsterisk ?? false;
  const source = normalizeActions ? normalizeChatActionText(text) : text;
  return parseInlineNodes(source, allowTags, normalizeActions, italicSingle);
}

/** Remove only supported display tags before sending text to speech. */
export function spokenInlineText(text: string): string {
  return text.replace(/<\/?(?:hl|big|sm)>/g, '');
}
