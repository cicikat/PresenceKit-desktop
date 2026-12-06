import { describe, expect, it } from 'vitest';
import type { StudioItem } from '../../shared/api/studio';
import { asChecklist, asTable, fileExtension, fileMetadata, formatFileSize, isHtmlFileName, isProsePreviewFile, isTextArtifactMime, itemFallbackTitle, noteText, toggleChecklistEntry, widgetArtifactId } from './studioModel';

function item(partial: Partial<StudioItem>): StudioItem {
  return {
    id: 'i1', type: 'note', ref: null, title: null, data: null,
    revision: 1, created_at: '', updated_at: '', ...partial,
  };
}

describe('studioModel', () => {
  it('reads note text and derives a first-line title', () => {
    const note = item({ type: 'note', data: { text: '  \n买牛奶和鸡蛋\n还有咖啡' } });
    expect(noteText(note)).toContain('买牛奶');
    expect(itemFallbackTitle(note)).toBe('买牛奶和鸡蛋');
  });

  it('detects checklists and toggles entries immutably', () => {
    const value = [{ text: 'a', done: false }, { text: 'b', done: true }];
    expect(asChecklist(value)).toEqual(value);
    const next = toggleChecklistEntry(value, 0) as Array<{ done: boolean }>;
    expect(next[0].done).toBe(true);
    expect((value[0] as { done: boolean }).done).toBe(false);
    expect(asChecklist([{ label: 'no-text' }])).toBeNull();
    expect(asChecklist([])).toBeNull();
  });

  it('detects tables from records and from columns/rows', () => {
    expect(asTable([{ name: '牛奶', qty: 2 }, { name: '鸡蛋', qty: 12 }]))
      .toEqual({ columns: ['name', 'qty'], rows: [['牛奶', '2'], ['鸡蛋', '12']] });
    expect(asTable({ columns: ['a'], rows: [[1], [null]] }))
      .toEqual({ columns: ['a'], rows: [['1'], ['']] });
    expect(asTable('plain string')).toBeNull();
    expect(asTable([{ text: 'x', done: false }])).not.toBeNull();
  });

  it('resolves widget artifact ids only for html_artifact widgets', () => {
    expect(widgetArtifactId(item({ type: 'widget', data: { kind: 'html_artifact', artifact_id: 'abc' } }))).toBe('abc');
    expect(widgetArtifactId(item({ type: 'widget', data: { kind: 'structured', value: [] } }))).toBeNull();
    expect(widgetArtifactId(item({ type: 'note', data: { text: 'x' } }))).toBeNull();
  });

  it('falls back to basenames and refs for reference items', () => {
    expect(itemFallbackTitle(item({ type: 'self_ref', ref: 'notes/today.md' }))).toBe('today.md');
    expect(itemFallbackTitle(item({ type: 'diary_ref', ref: '2026-12-01' }))).toBe('2026-12-01');
    expect(itemFallbackTitle(item({ type: 'file', ref: '清单.md' }))).toBe('清单.md');
    expect(itemFallbackTitle(item({ type: 'note', title: 'Named', data: { text: 'x' } }))).toBe('Named');
  });

  it('extracts file extension, metadata, and formatted sizes', () => {
    const fileItem = item({ type: 'file', ref: 'notes.md', data: { size: 2048, chars: 512 } });
    expect(fileExtension(fileItem)).toBe('MD');
    expect(fileMetadata(fileItem)).toEqual({ sizeBytes: 2048, chars: 512 });
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(isHtmlFileName('preview.HTML')).toBe(true);
    expect(isHtmlFileName('notes.md')).toBe(false);
    expect(isProsePreviewFile('随身储物格.md')).toBe(true);
    expect(isProsePreviewFile('notes.txt')).toBe(true);
    expect(isProsePreviewFile('config.json')).toBe(false);
    expect(isProsePreviewFile('index.html')).toBe(false);
    expect(isTextArtifactMime('text/markdown')).toBe(true);
    expect(isTextArtifactMime('text/html')).toBe(false);
  });
});
