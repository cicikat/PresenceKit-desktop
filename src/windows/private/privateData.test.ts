import { describe, expect, it } from 'vitest';
import { buildMemoryItems, latestDiaryFeeling } from './privateData';
import type { DiaryListItem } from '../../shared/api/types';
import type { FlowTimelineEntry } from '../../shared/design-mod/presenters/types';

const diary: DiaryListItem[] = [
  { date: '2026-12-04', title: '清晨日记', emotion: '日常', feeling: '煮茶的一点想法' },
  { date: '2026-12-01', title: '旧日记', emotion: null, feeling: '' },
];
const flow: FlowTimelineEntry[] = [
  { id: 'f1', text: '更新了记账本', mood: '平静', timestamp: Date.parse('2026-12-05T20:18:00') },
];

describe('private space memory derivation', () => {
  it('merges only real diary and flow sources, newest first', () => {
    const items = buildMemoryItems(diary, flow);
    expect(items.map(item => item.id)).toEqual(['flow:f1', 'diary:2026-12-04', 'diary:2026-12-01']);
    expect(items[1].excerpt).toBe('煮茶的一点想法');
  });

  it('returns an empty list when both sources are empty (honest empty state)', () => {
    expect(buildMemoryItems([], [])).toEqual([]);
  });

  it('respects the limit', () => {
    expect(buildMemoryItems(diary, flow, 2)).toHaveLength(2);
  });

  it('picks the newest non-empty diary feeling as the note', () => {
    expect(latestDiaryFeeling(diary)).toBe('煮茶的一点想法');
    expect(latestDiaryFeeling([{ date: '2026-12-01', title: 'x', emotion: null, feeling: '  ' }])).toBeNull();
    expect(latestDiaryFeeling([])).toBeNull();
  });
});
