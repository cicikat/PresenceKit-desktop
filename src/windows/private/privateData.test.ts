import { describe, expect, it } from 'vitest';
import { diaryNote } from './privateData';

describe('private space diary note', () => {
  it('keeps one short real sentence rather than an entire diary', () => {
    expect(diaryNote([{ date: '2026-12-05', title: '一天', emotion: '日常', feeling: '今天一起喝了茶。后来又聊了很久。' }])).toBe('今天一起喝了茶。');
  });
  it('bounds an unpunctuated long entry and never substitutes the emotion label', () => {
    expect(diaryNote([{ date: '2026-12-05', title: '一天', emotion: '平静', feeling: '' }])).toBeNull();
    const note = diaryNote([{ date: '2026-12-05', title: '一天', emotion: null, feeling: '记'.repeat(200) }]);
    expect(note).toHaveLength(90);
    expect(note?.endsWith('…')).toBe(true);
    expect(diaryNote([])).toBeNull();
  });
});
