import { describe, expect, it } from 'vitest';
import { hasMarkdownBlock, splitReplyParagraphs } from './replyParagraphs';

describe('splitReplyParagraphs (shared by 1:1 and group chat)', () => {
  it('splits plain prose on blank/line breaks and trims parts', () => {
    expect(splitReplyParagraphs('one\n\ntwo\nthree')).toEqual(['one', 'two', 'three']);
    expect(splitReplyParagraphs('  padded  \n  next ')).toEqual(['padded', 'next']);
    expect(splitReplyParagraphs('')).toEqual([]);
    expect(splitReplyParagraphs('   \n ')).toEqual([]);
  });

  it('keeps a Markdown heading block as one display unit', () => {
    const text = '# Title\nfirst line\nsecond line';
    expect(hasMarkdownBlock(text)).toBe(true);
    expect(splitReplyParagraphs(text)).toEqual([text]);
  });

  it('keeps Markdown lists and quotes as one display unit', () => {
    const list = '- a\n- b\n- c';
    expect(splitReplyParagraphs(list)).toEqual([list]);
    const quote = '> quoted\n> more';
    expect(splitReplyParagraphs(quote)).toEqual([quote]);
  });

  it('keeps fenced code blocks as one display unit', () => {
    const code = '```ts\nconst a = 1;\n\nconst b = 2;\n```';
    expect(splitReplyParagraphs(code)).toEqual([code]);
  });

  it('keeps Markdown tables as one display unit', () => {
    const table = '| a | b |\n| --- | --- |\n| 1 | 2 |';
    expect(hasMarkdownBlock(table)).toBe(true);
    expect(splitReplyParagraphs(table)).toEqual([table]);
  });
});
