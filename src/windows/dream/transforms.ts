import type { ResourceEntry, ResourceReport } from './resourceInspector';

export const stages = ['input', 'context', 'display'] as const;
type Stage = typeof stages[number];
export type Rule = { stage: Stage; pattern: string; replacement: string };
const unsafe = /[<>\x00-\x08\x0b\x0c\x0e-\x1f]|https?:\/\/|javascript:|__TAURI__|\b(?:fetch|eval|require)\s*\(|\b(?:window|document)\s*\.|=>/i;
const strip = (s: string) => s.replace(/^\^|\$$/g, '');

export function inspectRule(entry: ResourceEntry) {
  const source = entry.transform;
  if (!source) return { error: 'patternError' };
  const { replacement } = source;
  const pattern = source.pattern.startsWith('/') ? /^\/([^/]+)\/g$/.exec(source.pattern)?.[1] : source.pattern;
  if (!pattern || pattern.length > 96 || [...pattern].length > 48 || !strip(pattern)
    || /[\\^$.*+?{}[\]()|]/.test(strip(pattern)) || unsafe.test(pattern)) return { error: 'patternError' };
  if (replacement.length > 256 || [...replacement].length > 128 || unsafe.test(replacement)
    || /{{|}}|\$[0-9&\x60'$<]/.test(replacement)) return { error: 'replacementError' };
  if (!entry.enabled) return { error: 'disabledSource' };
  return { pattern, replacement };
}

export function drafts(reports: ResourceReport[]) {
  return reports.flatMap(report => report.entries.filter(e => e.kind === 'regex').map(entry => ({
    entry, path: report.name + ' · ' + entry.path, stage: 'display' as Stage, enabled: false, ...inspectRule(entry),
  })));
}

function replace(text: string, {pattern, replacement}: Rule) {
  const literal = strip(pattern);
  let result = '', cursor = 0;
  for (let n = 0; ; n++) {
    const i = pattern.endsWith('$') ? text.lastIndexOf(literal) : text.indexOf(literal, cursor);
    if (i < cursor || (pattern.startsWith('^') && i !== 0) ||
      (pattern.endsWith('$') && i + literal.length !== text.length)) break;
    if (n === 64) return;
    result += text.slice(cursor, i) + replacement;
    cursor = i + literal.length;
  }
  result += text.slice(cursor);
  if ([...result].length <= 4096) return result;
}

export function previewTransforms(sample: string, rules: Rule[], char: string, user: string,
  variables: Record<string, string>, time = new Date().toISOString().slice(11,16)) {
  let count = 0;
  const expanded = rules.length && [...sample].length <= 4096
    ? sample.replace(/{{\s*(char|user|time|getvar::([a-z0-9_-]{1,64}))\s*}}/gi, (raw, key: string, id: string) =>
        ++count > 64 ? raw : id ? (Object.prototype.hasOwnProperty.call(variables, id) ? variables[id] : raw)
          : ({char, user: user || '你', time} as Record<string,string>)[key.toLowerCase()])
    : sample;
  const skipped: number[] = [];
  function run(text: string, stage: Stage) {
    rules.forEach((rule, index) => {
      if (rule.stage !== stage) return;
      const next = [...text].length <= 4096 ? replace(text, rule) : undefined;
      if (next === undefined || !next.trim()) skipped.push(index + 1);
      else text = next;
    });
    return text;
  }
  const macroLimit = count > 64 || [...expanded].length > 4096;
  const start = macroLimit ? sample : expanded;
  const input = run(start, 'input');
  return { input, macroLimit, context: run(input, 'context'), display: run(start, 'display'), skipped };
}
