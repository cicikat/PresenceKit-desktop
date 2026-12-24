import { useEffect, useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import { castMessages } from '../../../shared/i18n/castMessages';
import { listCasts, publishCast, type CastOption, type CastChoice, type CastPreview } from '../../../shared/api/worldCast';
import type { ResourceReport } from '../resourceInspector';
import { bindings, fragments, castPlan, roles, type Draft } from '../castPlan';

export function DreamCasting({ reports }: { reports: ResourceReport[] }) {
  const m = castMessages[useI18n().language];
  const [rows, setRows] = useState(() => fragments(reports));
  const example = reports.length === 1 && reports[0].name === 'station-example.json';
  const [label, setLabel] = useState(example ? '雨夜车站' : '');
  const [interactive, setInteractive] = useState(example);
  const [preview, setPreview] = useState<CastPreview>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const plan = castPlan(label, rows, interactive);
  const resident = plan.entries.reduce((n,r) => n + (r.constant && r.kind !== 'opening' ? r.text.length : 0), 0);
  const invalid = !label.trim() || !plan.entries.length || plan.entries.length > 128 || resident > 6000 ||
    rows.some(r => r.enabled && (!r.text.trim() || r.text.length > 3000 || (!r.reviewed && bindings(r.text,r.names).length)));
  function patch(row: Draft, update: Partial<Draft>) {
    setRows(rows.map(r => r === row ? {...row,...update} : r));
  }
  function split(row: Draft) {
    let seq = rows.length + 1000;
    const parts = row.text.split(/\r?\n/).filter(t => t.trim());
    if (parts.length < 2 || parts.length > 128) return;
    setRows(rows.flatMap(r => r !== row ? [r] : parts.map(text => ({
      ...row, ref: row.ref.split(':')[0] + ':' + seq++, enabled: false, reviewed: false, text,
    }))));
  }
  async function submit() {
    if (invalid || busy) return;
    setBusy(true); setFailed(false);
    try { setPreview(await publishCast(plan, preview?.revision)); }
    catch { setFailed(true); setPreview(undefined); }
    finally { setBusy(false); }
  }

  return <details style={{fontSize:12,lineHeight:1.7}}>
    <summary>{m.title}</summary>
    <p>{m.intro}</p>
    <fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}} onChange={() => setPreview(undefined)}>
      <input value={label} maxLength={48} placeholder={m.label} aria-label={m.label} onChange={e => setLabel(e.target.value)} />
      {!rows.length && <p>{m.unsupported}</p>}
      {rows.map(row => {
        const unresolved = bindings(row.text,row.names);
        return <div key={row.ref} style={{paddingBlock:8,borderBottom:'1px solid var(--dt-border-soft)'}}>
          <label><input type="checkbox" checked={row.enabled} onChange={e => patch(row,{enabled:e.target.checked})} />
            {row.path} · {row.order} {row.keys.join(' / ')}</label>
          <select value={row.kind} aria-label={m.role} onChange={e => patch(row,{kind:e.target.value})}>
            {roles.map(k => <option key={k} value={k} disabled={!row.constant && ['opening','example','optional'].includes(k)}>{m[k]}</option>)}
          </select>
          <textarea value={row.text} aria-label={row.path} rows={3} style={{width:'100%',resize:'vertical'}}
            onChange={e => patch(row,{text:e.target.value,reviewed:false})} />
          {row.text.includes('\n') && <button className="dream-prefs__toggle" onClick={() => {split(row);setPreview(undefined);}}>{m.split}</button>}
          {unresolved.length > 0 && <label><input type="checkbox" checked={row.reviewed}
            onChange={e => patch(row,{reviewed:e.target.checked})} />{m.confirm} · {unresolved.join(' / ')}</label>}
        </div>;
      })}
      <label><input type="checkbox" checked={interactive} onChange={e => setInteractive(e.target.checked)} /> {m.interactive}</label>
      <div>{m.budget} · {resident} / 6000</div>
      {preview?.versions.map(v => <div key={v.world}>{v.world.slice(5,11)} · {m.diff} · {v.added} / {v.removed} / {v.changed}</div>)}
      {preview?.existing && <div>{m.same}</div>}
      {failed && <div role="alert">{m.error}</div>}
      {preview?.saved ? <strong>{m.saved}</strong> : <button className="dream-prefs__toggle" disabled={!!invalid}
        onClick={() => void submit()}>{busy ? m.busy : preview ? m.save : m.preview}</button>}
      <button className="dream-prefs__toggle" onClick={() => {setRows(fragments(reports));setPreview(undefined);}}>{m.reset}</button>
    </fieldset>
  </details>;
}

export function CastMenu({ choice, change, name }: {choice?: CastChoice; change: (c?: CastChoice) => void; name: string}) {
  const m = castMessages[useI18n().language];
  const [worlds,setWorlds] = useState<CastOption[]>([]);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    listCasts().then(r => { if (live && Array.isArray(r?.worlds)) setWorlds(r.worlds); })
      .catch(() => {if (live) setFailed(true);});
    return () => {live = false;};
  }, []);
  if (failed) return <small>{m.missing}</small>;
  if (!worlds.length) return null;
  const active = worlds.find(w => w.world === choice?.world);
  const show = (s:string) => s.replace(/{{\s*char\s*}}/gi, () => name);
  return <div style={{display:'grid',gap:8,maxHeight:'25vh',overflowY:'auto',fontSize:13}}>
    <select aria-label={m.title} value={active?.world || ''} onChange={e => {
      const w = worlds.find(v => v.world === e.target.value);
      change(w ? {world:w.world,opening:w.openings[0]?.ref || '',traits:[]} : undefined);
    }}>
      <option value="">{m.choose}</option>
      {worlds.map(w => <option key={w.world} value={w.world}>{w.label} · {w.world.slice(5,11)}</option>)}
    </select>
    {active && choice && <>
      {active.openings.length > 0 && <select aria-label={m.open} value={choice.opening}
        onChange={e => change({...choice,opening:e.target.value})}>
        <option value="">{m.free}</option>
        {active.openings.map(o => <option key={o.ref} value={o.ref}>{show(o.text).slice(0,60)}</option>)}
      </select>}
      <div>{show(active.openings.find(o => o.ref === choice.opening)?.text || '')}</div>
      {active.traits.map(t => <label key={t.ref}><input type="checkbox" checked={choice.traits.includes(t.ref)}
        onChange={e => change({...choice,traits:e.target.checked ? [...choice.traits,t.ref] : choice.traits.filter(v => v !== t.ref)})} />
        {show(t.text)}</label>)}
    </>}
  </div>;
}
