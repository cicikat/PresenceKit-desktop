export interface Ending {
  id: string;
  kind: 'normal' | 'missed' | 'hidden';
  title: string;
  text: string;
  art: 'moon' | 'rain' | 'dawn';
}
export interface Gallery { endings: Ending[]; read: string[]; rewards: string[] }
export interface StoryPace { mode: 'free' | 'guided' | 'strict'; paused: boolean; version: number }
export interface StoryGraph { version: 1; pace?: StoryPace; clues: string[]; hint: string; read: boolean; items: string[]; ending?: Ending }

const list = (input: unknown): string[] =>
  Array.isArray(input) ? input.filter((v): v is string => typeof v === 'string' && !!v.trim()) : [];

export function ending(input: unknown): Ending | undefined {
  if (!input || typeof input !== 'object') return;
  const { id, kind, title, text, art } = input as Ending;
  if (![id, title, text].every(s => typeof s === 'string' && !!s.trim())
      || !['normal','missed','hidden'].includes(kind) || !['moon','rain','dawn'].includes(art)) return;
  return { id, kind, title, text, art };
}

export function galleries(input: unknown): Record<string, Gallery> {
  const result: Record<string, Gallery> = Object.create(null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return result;
  for (const [id, item] of Object.entries(input)) {
    if (!Array.isArray(item?.endings)) continue;
    const endings = item.endings.map(ending).filter(Boolean);
    result[id] = { endings, read: list(item.read), rewards: list(item.rewards) };
  }
  return result;
}

export function storyGraph(input: unknown): StoryGraph | undefined {
  const item = input as StoryGraph | undefined;
  if (item?.version !== 1) return;
  const p = item.pace;
  const pace = p && ['free','guided','strict'].includes(p.mode) && typeof p.paused === 'boolean'
    && Number.isSafeInteger(p.version) && p.version >= 0
    ? {mode:p.mode,paused:p.paused,version:p.version} : undefined;
  return { version: 1, pace, clues: list(item.clues), hint: typeof item.hint === 'string' ? item.hint : '',
    read: item.read === true, items: list(item.items), ending: ending(item.ending) };
}
