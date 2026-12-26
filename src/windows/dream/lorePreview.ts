import { inspectRule } from './transforms';
import type { Draft } from './castPlan';
import type { ResourceEntry } from './resourceInspector';

export type LoreSettings = { version: 1; budget: number; depth: number; limit: number };
export const defaultLore: LoreSettings = { version: 1, budget: 2000, depth: 2, limit: 32 };
export const loreRanges = { budget: [1, 6000], depth: [0, 4], limit: [1, 64] } as const;
export function validLore(config: LoreSettings) {
  return config.version === 1 && Object.entries(loreRanges).every(([key, [low, high]]) => {
    const n = config[key as keyof typeof loreRanges];
    return Number.isInteger(n) && n >= low && n <= high;
  });
}

export function compatibility(e: ResourceEntry) {
  if (e.kind === 'regex' && !inspectRule(e).error) return 'converted';
  if (e.features.some(k => ['host','dom','script','request','remote'].includes(k)) || e.kind === 'asset') return 'dependency';
  if (e.unsupported.length || e.features.length || !e.text.trim() || /[<>]/.test(e.text)
    || ['extension','system_prompt','post_history_instructions','regex','preset'].includes(e.kind)) return 'unsupported';
  return e.kind === 'lore' ? 'direct' : 'converted';
}

export function selectedRows(rows: Draft[], enhanced: boolean) {
  const seen = new Set<string>();
  return rows.filter(row => {
    if (!row.enabled) return false;
    if (!enhanced || row.kind === 'opening' || row.kind === 'optional') return true;
    const key = JSON.stringify([row.kind, row.order, row.text.trim(), row.constant, row.keys]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type Reason = 'disabled' | 'duplicate' | 'resident' | 'separate' | 'unmatched' | 'depthStop'
  | 'overBudget' | 'overLimit' | 'triggered';
type Trace = { reason: Reason; chain: string[] };
type Source = { text: string; chain: string[] };
const lower = (s: string) => s.toLowerCase();

export function traceLore(rows: Draft[], sample: string, config: LoreSettings) {
  if (!validLore(config)) throw Error('invalid lore settings');
  const traces = new Map<string, Trace>();
  const selected = new Set(selectedRows(rows, true));
  const dynamic: Draft[] = [];
  const permanent = new Set<string>();
  let sources: Source[] = [{ text: lower(sample), chain: [] }];
  for (const row of rows) {
    let reason: Reason;
    if (!row.enabled) reason = 'disabled';
    else if (!selected.has(row)) reason = 'duplicate';
    else if (['opening','example','optional'].includes(row.kind)) reason = 'separate';
    else if (row.constant) {
      permanent.add(row.text.trim());
      sources.push({ text: lower(row.text.trim()), chain: [row.path] });
      reason = 'resident';
    } else {
      dynamic.push(row);
      reason = 'unmatched';
    }
    traces.set(row.ref, { reason, chain: [] });
  }
  const seen = new Set<string>();
  let used = 0;
  dynamic.sort((a,b) => a.order - b.order);
  for (let level = 0; level <= config.depth + 1 && sources.length; level++) {
    const next: Source[] = [];
    for (const row of dynamic) {
      const trace = traces.get(row.ref)!;
      if (trace.reason !== 'unmatched') continue;
      const source = sources.find(s => row.keys.some(k => k && s.text.includes(lower(k))));
      if (!source) continue;
      const key = row.keys.find(k => k && source.text.includes(lower(k)))!;
      trace.chain = [...source.chain, key];
      const text = row.text.trim();
      const size = [...text].length;
      if (level > config.depth) trace.reason = 'depthStop';
      else if (permanent.has(text) || seen.has(text)) trace.reason = 'duplicate';
      else if (seen.size >= config.limit) trace.reason = 'overLimit';
      else if (used + size > config.budget) trace.reason = 'overBudget';
      else {
        trace.reason = 'triggered';
        used += size;
        seen.add(text);
        next.push({ text: lower(text), chain: trace.chain });
      }
    }
    sources = next;
  }
  const hits = dynamic.filter(r => traces.get(r.ref)?.reason === 'triggered');
  return { traces, used, hits };
}
