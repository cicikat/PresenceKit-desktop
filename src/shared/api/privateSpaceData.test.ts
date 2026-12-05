import { describe, expect, it } from 'vitest';
import { normalizeMemorySummaries, normalizeTodayMoments } from './privateSpaceData';

describe('private space server projections', () => {
  it('uses real memory summaries and excludes mood/focus-only records', () => {
    expect(normalizeMemorySummaries({ mid_term: [{ mid_id: 'one', summary: '一起确定了周末的计划', ts: 1796400000 }, { text: '看你', mood: '平静' }], episodic: [{ id: 'two', narrative_summary: '第一次一起做饭', occurred_at: 1796300000, emotion_peak: 'happy' }] })).toEqual([
      { id: 'mid-term:one', summary: '一起确定了周末的计划', at: 1796400000000, source: 'mid-term' },
      { id: 'episodic:two', summary: '第一次一起做饭', at: 1796300000000, source: 'episodic' },
    ]);
  });
  it('keeps moments title, short summary and source with timezone-aware order', () => {
    const data = normalizeTodayMoments({ date: '2026-12-05', moments: [
      { kind: 'diary', at: '2026-12-05T08:12:00+0800', title: '清晨的日记', summary: '泡了一杯茶', ref: '2026-12-05' },
      { kind: 'space', at: '2026-12-05T20:18:00+08:00', title: '共同记账本', summary: '更新了一页记录', ref: 'space' },
      { kind: 'mood', at: 1796400000, title: '平静', summary: '看你', ref: '' },
    ] });
    expect(data.moments.map(item => item.kind)).toEqual(['space', 'diary']);
    expect(data.moments[0].summary).toBe('更新了一页记录');
  });
  it('distinguishes empty data from a missing/malformed endpoint', () => {
    expect(normalizeMemorySummaries({ mid_term: [], episodic: [] })).toEqual([]);
    expect(normalizeTodayMoments({ date: '2026-12-05', moments: [] }).moments).toEqual([]);
    expect(() => normalizeTodayMoments({})).toThrow();
    expect(() => normalizeTodayMoments({ date: 'invalid', moments: [] })).toThrow();
    expect(() => normalizeMemorySummaries({})).toThrow();
  });
});
