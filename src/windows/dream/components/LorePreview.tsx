import { useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import { loreMessages } from '../../../shared/i18n/loreMessages';
import type { Draft } from '../castPlan';
import { loreRanges, traceLore, type LoreSettings } from '../lorePreview';

export function LorePreview({ rows, config, change, invalid }: {
  rows: Draft[]; config: LoreSettings; change: (settings: LoreSettings) => void; invalid: boolean;
}) {
  const m = loreMessages[useI18n().language];
  const [sample, setSample] = useState('');
  const result = invalid ? null : traceLore(rows, sample, config);
  return <section style={{ padding: 8, background: 'var(--dt-surface-2)' }}>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {(['budget','depth','limit'] as const).map(key => {
        const [min,max] = loreRanges[key];
        return <label key={key}>{m[key]} ({min}–{max}) <input type="number" min={min} max={max} step={1}
          style={{width: 70}} value={Number.isNaN(config[key]) ? '' : config[key]}
          onChange={e => change({ ...config, [key]: e.target.valueAsNumber })}/></label>;
      })}
    </div>
    <label>{m.sample}
      <textarea rows={2} maxLength={6000} value={sample} style={{width:'100%'}} onChange={e => setSample(e.target.value)}/>
    </label>
    <small>{m.notice}</small>
    {!result ? <p role="alert">{m.invalid}</p> : <>
      <div>{m.budget} {result.used}/{config.budget} · {m.limit} {result.hits.length}/{config.limit}</div>
      {!!result.hits.length && <div>{m.order} · {result.hits.map(r => r.path).join(' → ')}</div>}
      <div style={{ maxHeight: 220, overflowY: 'auto' }}>
        {rows.map(row => {
          const trace = result.traces.get(row.ref)!;
          return <div key={row.ref}>{row.path} · <strong>{m[trace.reason]}</strong> {trace.chain.join(' → ')}</div>;
        })}
      </div>
    </>}
  </section>;
}
