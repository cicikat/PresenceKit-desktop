export interface TodayMoment {
  kind: 'diary' | 'artifact' | 'space';
  at: number;
  title: string;
  summary: string;
  ref: string;
}
export interface TodayMoments { date: string; moments: TodayMoment[] }
export interface MemorySummary { id: string; summary: string; at: number; source: 'mid-term' | 'episodic' }
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function timestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  return typeof value === 'string' ? Date.parse(value) || 0 : 0;
}
export function normalizeTodayMoments(value: unknown): TodayMoments {
  const raw = record(value);
  if (typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date) || !Date.parse(raw.date) || !Array.isArray(raw.moments)) throw new Error('Invalid moments response');
  const moments = raw.moments.flatMap(value => {
    const row = record(value), at = timestamp(row.at);
    if (!['diary', 'artifact', 'space'].includes(String(row.kind)) || !at || typeof row.title !== 'string' || typeof row.summary !== 'string' || typeof row.ref !== 'string') return [];
    return [{ kind: row.kind as TodayMoment['kind'], at, title: row.title, summary: row.summary, ref: row.ref }];
  });
  return { date: raw.date, moments: moments.sort((a, b) => b.at - a.at) };
}
export function normalizeMemorySummaries(value: unknown): MemorySummary[] {
  const raw = record(value);
  if (!Array.isArray(raw.mid_term) || !Array.isArray(raw.episodic)) throw new Error('Invalid memory response');
  const parse = (values: unknown[], source: MemorySummary['source']) => values.flatMap((value, index) => {
    const row = record(value);
    const summary = (source === 'episodic' ? row.narrative_summary : row.summary);
    if (typeof summary !== 'string' || !summary.trim()) return [];
    return [{ id: `${source}:${String(row.id ?? row.mid_id ?? index)}`, summary: summary.trim(), at: timestamp(row.occurred_at ?? row.ts ?? row.timestamp), source }];
  });
  return [...parse(raw.mid_term, 'mid-term'), ...parse(raw.episodic, 'episodic')].sort((a, b) => b.at - a.at);
}
