import { useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import { loreMessages } from '../../../shared/i18n/loreMessages';
import { previewTransforms, stages, type drafts, type Rule } from '../transforms';

type Rows = ReturnType<typeof drafts>;
export function TransformPreview({ rows, change, rules }: {
  rows: Rows; change: (rows: Rows) => void; rules: Rule[];
}) {
  const m = loreMessages[useI18n().language];
  const [sample, setSample] = useState('{{char}} · {{user}} · {{time}} UTC · {{getvar::score}}');
  const [char, setChar] = useState('Alex');
  const [user, setUser] = useState('Sam');
  const [score, setScore] = useState('3');
  const preview = previewTransforms(sample, rules, char, user, {score});
  function patch(index: number, update: { enabled?: boolean; stage?: Rule['stage'] }) {
    change(rows.map((row,i) => i === index ? {...row,...update} : row));
  }
  return <details style={{overflowWrap:'anywhere'}}>
    <summary>{m.conversions} · {rules.length}/12</summary>
    <p>{m.guide}</p>
    <code>{'{{char}} · {{user}} · {{time}} UTC · {{getvar::score}}'}</code>
    {rows.map((row,i) => <div key={i}>
      <label><input type="checkbox" checked={row.enabled} disabled={!!row.error || (!row.enabled && rules.length >= 12)}
        onChange={e => patch(i,{enabled:e.target.checked})}/>{row.path}</label>
      {row.error ? <div>{m[row.error]}</div> : <>
        <select aria-label={row.path} value={row.stage} onChange={e => patch(i,{stage:e.target.value as Rule['stage']})}>
          {stages.map(stage => <option key={stage} value={stage}>{m[stage]}</option>)}
        </select>
        <div style={{whiteSpace:'pre-wrap'}}>{row.pattern} → {row.replacement}</div>
      </>}
      <details><summary>{m.original}</summary><div style={{whiteSpace:'pre-wrap'}}>{row.entry.text}</div></details>
    </div>)}
    <label>{m.testChar}<input maxLength={48} value={char} onChange={e => setChar(e.target.value)}/></label>
    <label>{m.testUser}<input maxLength={48} value={user} onChange={e => setUser(e.target.value)}/></label>
    <label>{m.testValue} score<input maxLength={48} value={score} onChange={e => setScore(e.target.value)}/></label>
    <label>{m.sampleText}<textarea style={{width:'100%'}} maxLength={4096} value={sample} onChange={e => setSample(e.target.value)}/></label>
    {stages.map(stage => <div key={stage} style={{whiteSpace:'pre-wrap'}}>{m[stage]} · {preview[stage]}</div>)}
    {preview.macroLimit && <div role="alert">{m.macroLimit}</div>}
    {!!preview.skipped.length && <div role="alert">{m.overflow} · {preview.skipped.join(', ')}</div>}
  </details>;
}
