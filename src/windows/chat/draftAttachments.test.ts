import { describe, expect, it } from 'vitest';
import { fileToDraft, attachmentKind, mergeAttachments, type DraftAttachment } from './draftAttachments';

const draft = (filename: string): DraftAttachment => ({ id: filename, filename });
describe('attachment draft contract', () => {
  it('normalizes extensionless clipboard images before multipart upload', async () => {
    const saved = globalThis.FileReader;
    try {
      globalThis.FileReader = class {
        result = 'data:image/png;base64,YQ==';
        onload?: () => void;
        readAsDataURL() { this.onload?.(); }
      } as unknown as typeof FileReader;
      expect(await fileToDraft(new File(['a'], 'image', { type: 'image/png' }))).toMatchObject({
        filename: 'image.png', dataB64: 'YQ==',
      });
    } finally { globalThis.FileReader = saved; }
  });
  it('stages multiple images without changing the existing draft', () => {
    const first = [draft('first.png')];
    expect(mergeAttachments(first, [draft('second.JPG')])).toHaveLength(2);
    expect(first).toHaveLength(1);
    expect(attachmentKind('scan.JPEG')).toBe('image');
  });
  it('accepts new document types through the same staging boundary', () => {
    for (const filename of ['ledger.CSV', 'table.tsv', 'book.xlsx', 'note.pdf', 'slides.pptx', 'data.json', 'config.yaml', 'page.html', 'script.py']) {
      expect(attachmentKind(filename)).toBe('document');
      expect(mergeAttachments([], [draft(filename)])[0].filename).toBe(filename);
      expect(() => mergeAttachments([draft(filename)], [draft('photo.png')])).toThrow('singleDocument');
    }
  });
  it('rejects mixed media, multiple documents and unsupported types atomically', () => {
    expect(() => mergeAttachments([draft('note.md')], [draft('photo.png')])).toThrow('singleDocument');
    expect(() => mergeAttachments([draft('note.md')], [draft('other.txt')])).toThrow('singleDocument');
    expect(() => mergeAttachments([], [draft('app.exe')])).toThrow('unsupported');
    expect(() => mergeAttachments([], Array.from({ length: 11 }, (_, i) => draft(`${i}.png`)))).toThrow('countLimit');
  });
});
