import { memo, useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Plugin } from 'unified';
import type { Root } from 'mdast';
import { normalizeActionOutsideCode, normalizeMarkdownSource } from './chatDisplay';
import './assistantMarkdown.css';

type Node = {
  type: string;
  value?: string;
  children?: Node[];
  data?: Record<string, unknown>;
};
type AttentionToken = { _open?: boolean; _close?: boolean };
type MicromarkConstruct = {
  name?: string;
  resolveAll?: (events: unknown[], context: { parser: { constructs: { text: Record<number, MicromarkConstruct[]> } } }) => unknown[];
  tokenize: (
    this: { previous: number | null; parser: { constructs: { text: Record<number, MicromarkConstruct[]> } } },
    effects: { exit: (type: string) => AttentionToken },
    ok: (code: number | null) => unknown,
    nok: unknown,
  ) => unknown;
};

const legacyPair = /<(hl|big|sm)>([^<]{0,200})<\/\1>/g;
const NON_ASCII_PUNCT_RE = /[\p{P}\p{S}]/u;

function isNonAsciiPunct(code: number | null): boolean {
  return typeof code === 'number' && code > 0x7f && NON_ASCII_PUNCT_RE.test(String.fromCodePoint(code));
}

// CommonMark rejects `*` / `**` flanking across non-ASCII CJK punctuation
// (e.g. "**你好！**啊" or "我**（笑）**"). Allow CJK punctuation to open/close
// `*` attention sequences while keeping escaped `\*`, code, and ASCII math intact.
const remarkCjkAttention: Plugin<[], Root> = function () {
  const data = this.data() as { micromarkExtensions?: unknown[] };
  const extensions = data.micromarkExtensions ?? (data.micromarkExtensions = []);
  const attentionOverride: MicromarkConstruct = {
    name: 'cjkAttention',
    resolveAll(events, context) {
      const base = (context.parser.constructs.text[42] || []).find(c => c.name === 'attention');
      return base?.resolveAll ? base.resolveAll(events, context) : events;
    },
    tokenize(effects, ok, nok) {
      const base = (this.parser.constructs.text[42] || []).find(c => c.name === 'attention');
      if (!base) return nok;
      const beforeCode = this.previous;
      let seqToken: AttentionToken | undefined;
      const wrappedEffects = Object.create(effects) as typeof effects;
      wrappedEffects.exit = type => {
        const token = effects.exit(type);
        if (type === 'attentionSequence') seqToken = token;
        return token;
      };
      const wrappedOk = (code: number | null) => {
        if (seqToken) {
          if (isNonAsciiPunct(code)) seqToken._open = true;
          if (isNonAsciiPunct(beforeCode)) seqToken._close = true;
        }
        return ok(code);
      };
      return base.tokenize.call(this, wrappedEffects, wrappedOk, nok);
    },
  };
  extensions.push({ text: { 42: attentionOverride } });
};

// Transform only parsed HTML nodes. Code spans/fences never visit this path.
const remarkLegacy: Plugin<[], Root> = function () {
  const parse = (text: string) => this.parse(text) as Root;
  function visit(parent: Node) {
    if (!parent.children) return;
    const children = parent.children;
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      const opening = child.type === 'html' && /^<(hl|big|sm)>$/.exec(child.value || '');
      if (opening) {
        const end = children.findIndex((node, at) => at > index && node.type === 'html' && node.value === `</${opening[1]}>`);
        if (end > index) {
          const content = children.slice(index + 1, end);
          const wrapped: Node = {type:'emphasis', children:content, data:{hName:'span',hProperties:{className:[`chat-inline-${opening[1]}`]}}};
          children.splice(index, end - index + 1, wrapped);
          visit(wrapped);
          continue;
        }
      }
      if (child.type === 'html' && child.value && /<(hl|big|sm)>[^<]{0,200}<\/\1>/.test(child.value)) {
        const converted = child.value.replace(legacyPair, (_, tag, body) => `[${body}](presence-inline:${tag})`);
        const parsed = parse(converted).children as unknown as Node[];
        const replacement = parent.type === 'root' ? parsed : parsed.flatMap(node => node.type === 'paragraph' ? node.children || [] : [node]);
        children.splice(index, 1, ...replacement);
        index--;
        continue;
      }
      visit(child);
    }
  }
  return tree => visit(tree as unknown as Node);
};

// Convert single newlines inside text nodes (e.g. tight list items or paragraphs)
// into explicit <br /> breaks without altering code blocks or inter-element gaps.
const remarkSoftBreaks: Plugin<[], Root> = function () {
  function visit(parent: Node) {
    if (!parent.children) return;
    const next: Node[] = [];
    for (const child of parent.children) {
      if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('\n')) {
        const lines = child.value.split('\n');
        lines.forEach((line, idx) => {
          if (line) next.push({ type: 'text', value: line });
          if (idx < lines.length - 1) next.push({ type: 'break' });
        });
        continue;
      }
      if (child.type !== 'code' && child.type !== 'inlineCode') visit(child);
      next.push(child);
    }
    parent.children = next;
  }
  return tree => visit(tree as unknown as Node);
};

export function safeMarkdownUrl(value: string): string {
  if (/^presence-inline:(hl|big|sm)$/.test(value)) return value;
  if (!/^https?:\/\//i.test(value) || /[\s\u0000-\u001f]/.test(value)) return '';
  try {
    const parsed = new URL(value);
    return parsed.hostname && !parsed.username && !parsed.password ? value : '';
  } catch { return ''; }
}

export interface AssistantMarkdownProps {
  text: string;
  variant?: 'chat' | 'document';
  inline?: boolean;
  allowTags?: boolean;
  normalizeActions?: boolean;
  disableLinks?: boolean;
  className?: string;
}

export const AssistantMarkdown = memo(function AssistantMarkdown({
  text,
  variant = 'chat',
  inline = false,
  allowTags = true,
  normalizeActions = false,
  disableLinks = false,
  className,
}: AssistantMarkdownProps) {
  const source = useMemo(() => {
    const normalized = normalizeMarkdownSource(text);
    return normalizeActions ? normalizeActionOutsideCode(normalized) : normalized;
  }, [text, normalizeActions]);
  const plugins = useMemo(
    () => (allowTags
      ? [remarkCjkAttention, remarkGfm, remarkLegacy, remarkSoftBreaks]
      : [remarkCjkAttention, remarkGfm, remarkSoftBreaks]),
    [allowTags],
  );
  const classes = ['chat-markdown', variant === 'document' ? 'is-document' : '', inline ? 'is-inline' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  const Wrapper = inline ? 'span' : 'div';
  return <Wrapper className={classes}><Markdown
    remarkPlugins={plugins}
    urlTransform={safeMarkdownUrl}
    components={{
      img: ({alt}) => <span>{alt || ''}</span>,
      ...(inline ? { p: ({children}) => <span>{children}</span> } : {}),
      a: ({href, children}) => {
        if (allowTags && href?.startsWith('presence-inline:')) return <span className={`chat-inline-${href.split(':')[1]}`}>{children}</span>;
        if (disableLinks || !href) return <span>{children}</span>;
        return <a href={href} rel="noopener noreferrer" target="_blank" onClick={event => {event.preventDefault(); void openUrl(href).catch(() => {});}}>{children}</a>;
      },
      table: ({children}) => <div className="chat-markdown-table"><table>{children}</table></div>,
    }}
  >{source}</Markdown></Wrapper>;
});
