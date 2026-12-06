import { describe, expect, it } from 'vitest';
import { streamDisplayText } from './streamDisplay';
import { renderInlineStyled, spokenInlineText } from '../../shared/chat/inlineStyle';
import { renderToStaticMarkup } from 'react-dom/server';

describe('live inline display', () => {
  it('renders styles before canonical delivery, including an unfinished closing tag', () => {
    for (const text of ['<big>Hello', '<big>Hello</bi', '<big>Hello</big>']) {
      expect(renderToStaticMarkup(renderInlineStyled(streamDisplayText(text)))).toContain('font-size:1.18em');
      expect(renderToStaticMarkup(renderInlineStyled(streamDisplayText(text)))).not.toContain('&lt;big');
    }
  });
  it('withholds split style tokens without hiding ordinary comparisons', () => {
    expect(streamDisplayText('Hello <h')).toBe('Hello ');
    expect(streamDisplayText('1 < 2')).toBe('1 < 2');
  });
  it('keeps arbitrary HTML escaped and preserves complete adjacent styles', () => {
    const result = renderToStaticMarkup(renderInlineStyled(streamDisplayText('<hl>A</hl><sm>B</sm><script>alert(1)</script>')));
    expect(result).toContain('font-weight:600');
    expect(result).toContain('font-size:0.85em');
    expect(result).toContain('&lt;script&gt;');
    expect(result).not.toContain('<script>');
  });
  it('keeps display tags out of speech while leaving arbitrary text intact', () => {
    expect(spokenInlineText('<hl>你好</hl><big>世界</big><script>x</script>'))
      .toBe('你好世界<script>x</script>');
  });
  it('renders **bold** and ***emphasis*** alongside action normalization and inline tags', () => {
    const userHtml = renderToStaticMarkup(
      renderInlineStyled('*摸头* **重点** **a** **b** ***动作*** <hl>keep</hl>', { allowTags: false, normalizeActions: true }),
    );
    expect(userHtml).toContain('（摸头）');
    expect(userHtml).toContain('<strong>重点</strong>');
    expect(userHtml).toContain('<strong>a</strong> <strong>b</strong>');
    expect(userHtml).toContain('<strong>（动作）</strong>');
    expect(userHtml).toContain('&lt;hl&gt;keep&lt;/hl&gt;');
    expect(userHtml).not.toContain('*');

    const streamHtml = renderToStaticMarkup(
      renderInlineStyled('<hl>**重点**</hl> **<hl>高亮</hl>** *轻声*', { italicSingleAsterisk: true }),
    );
    expect(streamHtml).toContain('font-weight:600');
    expect(streamHtml).toContain('<strong>重点</strong>');
    expect(streamHtml).toContain('<strong><span');
    expect(streamHtml).toContain('<em>轻声</em>');
    expect(streamHtml).not.toContain('*');
  });
});
