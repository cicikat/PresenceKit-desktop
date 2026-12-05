import type { DiaryListItem } from '../../shared/api/types';
import type { FlowTimelineEntry } from '../../shared/design-mod/presenters/types';

/** Pure derivations for the private space "shared memories" wall.
 * Sources are only real, already-fetched data: diary list entries (from
 * /diary/list through the diary presenter) and the flow timeline (from the
 * state engine through the flow presenter). Nothing is invented here —
 * when both sources are empty the wall renders its honest empty state. */
export interface MemoryItem {
  id: string;
  title: string;
  excerpt: string;
  source: 'diary' | 'flow';
  sortKey: number;
}

export function buildMemoryItems(
  diaryEntries: readonly DiaryListItem[],
  flowTimeline: readonly FlowTimelineEntry[],
  limit = 6,
): MemoryItem[] {
  const fromDiary: MemoryItem[] = diaryEntries.map(entry => ({
    id: `diary:${entry.date}`,
    title: entry.title,
    excerpt: (entry.feeling || '').trim(),
    source: 'diary',
    sortKey: Date.parse(entry.date) || 0,
  }));
  const fromFlow: MemoryItem[] = flowTimeline.map(entry => ({
    id: `flow:${entry.id}`,
    title: entry.text,
    excerpt: entry.mood || '',
    source: 'flow',
    sortKey: entry.timestamp,
  }));
  return [...fromDiary, ...fromFlow]
    .sort((a, b) => b.sortKey - a.sortKey)
    .slice(0, Math.max(0, limit));
}

/** The one-line note on the memories wall: the newest diary feeling, if any. */
export function latestDiaryFeeling(entries: readonly DiaryListItem[]): string | null {
  for (const entry of entries) {
    const feeling = (entry.feeling || '').trim();
    if (feeling) return feeling;
  }
  return null;
}
