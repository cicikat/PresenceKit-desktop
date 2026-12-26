import { selectedRows, type LoreSettings } from './lorePreview';
import type { ResourceReport } from './resourceInspector';

export const roles = ['world','job','outfit','history','voice','npc','goal','example','opening','optional'];
export type Draft = { ref: string; kind: string; text: string; order: number; keys: string[];
  constant: boolean; enabled: boolean; path: string; names: string[]; reviewed: boolean };

export function bindings(text: string, names: string[]) {
  return Array.from(new Set([...names.filter(name => name && text.includes(name)),
    ...(text.match(/他|她|其|\b(?:he|she|his|her|they)\b/gi) ?? [])]));
}

export function fragments(reports: ResourceReport[]): Draft[] {
  const rows: Draft[] = [];
  for (const report of reports) {
    if (!['card','book'].includes(report.kind)) continue;
    report.entries.forEach((e, i) => {
      if (!e.text.trim() || e.unsupported.length || e.features.length ||
          ['script','extension','asset','regex','system_prompt','post_history_instructions'].includes(e.kind)) return;
      const names = [report.character,...report.aliases].filter(Boolean);
      const kind = ['opening','first_mes'].includes(e.kind) ? 'opening' :
        e.kind === 'mes_example' ? 'example' : ['description','personality'].includes(e.kind) ? 'optional' : 'world';
      rows.push({ ref: report.fingerprint + ':' + i, text: e.text, order: e.order, kind,
        enabled: e.enabled && kind !== 'optional' && !bindings(e.text, names).length, reviewed: false,
        keys: e.keys, constant: e.constant, path: report.name + ' · ' + e.path, names });
    });
  }
  return rows;
}

export function castPlan(label: string, rows: Draft[], interactive: boolean, lore?: LoreSettings) {
  const entries = selectedRows(rows, !!lore).map(({ref,kind,text,order,keys,constant}) =>
    ({ref,kind,text,order,keys,constant}));
  return {label, entries, ...(lore ? { lore } : {}), capabilities: interactive ? ['choices','status'] : []};
}
