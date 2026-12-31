import { useEffect, useState } from 'react';
import { getActiveCharacterInfo } from '../../../shared/activeCharacter';
import { getUIPref, setUIPref } from '../../../shared/uiPreferences';
import { useI18n } from '../../../shared/i18n';
import { defaultLore, validLore } from '../lorePreview';
import { TransformPreview } from './TransformPreview';
import { drafts, type Rule } from '../transforms';
import { LorePreview } from './LorePreview';
import { loreMessages } from '../../../shared/i18n/loreMessages';
import { dreamHomeMessages } from '../../../shared/i18n/dreamHomeMessages';
import { castMessages } from '../../../shared/i18n/castMessages';
import { listCasts, publishCast, type CastOption, type CastChoice, type CastPreview } from '../../../shared/api/worldCast';
import type { ResourceReport } from '../resourceInspector';
import { bindings, fragments, castPlan, roles, type Draft } from '../castPlan';

export function DreamCasting({ reports }: { reports: ResourceReport[] }) {
  const m = castMessages[useI18n().language];
  const [enhanced, setEnhanced] = useState(false);
  const [config, setConfig] = useState(defaultLore);
  const lore = loreMessages[useI18n().language];
  const [rows, setRows] = useState(() => fragments(reports));
  const [label, setLabel] = useState('');
  const [interactive, setInteractive] = useState(false);
  const [preview, setPreview] = useState<CastPreview>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rules, setRules] = useState(() => drafts(reports));
  const transforms: Rule[] = rules.flatMap(r => r.enabled && r.pattern && r.replacement !== undefined
    ? [{stage: r.stage, pattern: r.pattern, replacement: r.replacement}] : []);
  const plan = { ...castPlan(label, rows, interactive, enhanced ? config : undefined),
    ...(transforms.length ? {transforms} : {}) };
  const tooLarge = plan.entries.length > 128 || plan.entries.reduce((n,r) => n + [...r.text].length, 0) > 24000;
  const badKeys = plan.entries.some(r => r.keys.length > 24 || r.keys.some(k => !k.trim() || k !== k.trim() || [...k].length > 64));
  const loreInvalid = enhanced && (!validLore(config) || tooLarge || badKeys);
  const resident = plan.entries.reduce((n,r) => n + (r.constant && r.kind !== 'opening' ? [...r.text.trim()].length : 0), 0);
  const invalid = !label.trim() || !plan.entries.length || tooLarge || loreInvalid || resident > 6000 ||
    rows.some(r => r.enabled && (!r.text.trim() || [...r.text].length > 3000 || (!r.reviewed && bindings(r.text,r.names).length)));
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
      {!!rows.length && <div><label>
        <input type="checkbox" checked={enhanced} onChange={e => setEnhanced(e.target.checked)}/> {lore.enhance}
      </label></div>}
      {enhanced && <LorePreview rows={rows} config={config} change={setConfig} invalid={loreInvalid}/>}
      {!!rules.length && <TransformPreview rows={rules} change={setRules} rules={transforms}/>}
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
      <button className="dream-prefs__toggle" onClick={() => {setRows(fragments(reports));setPreview(undefined);setEnhanced(false);setConfig(defaultLore);setRules(drafts(reports));}}>{m.reset}</button>
    </fieldset>
  </details>;
}

function choiceKey(world: string) {
  const id = getActiveCharacterInfo().id;
  return id ? 'dream.cast.' + encodeURIComponent(id) + '.' + world : '';
}

function restoreChoice(world: CastOption): CastChoice {
  const fallback = { world: world.world, opening: world.openings[0]?.ref ?? '', traits: [] };
  const key = choiceKey(world.world);
  if (!key || !world.performances?.length) return fallback;
  const saved = getUIPref<CastChoice | null>(key, null);
  if (!saved || saved.world !== world.world || !Array.isArray(saved.traits)
      || !saved.traits.every(ref => world.traits.some(t => t.ref === ref))
      || (saved.opening !== '' && !world.openings.some(o => o.ref === saved.opening))
      || (saved.performance && !world.performances.some(p => p.id === saved.performance))) return fallback;
  return { world: world.world, opening: saved.opening, traits: saved.traits,
    ...(saved.performance ? { performance: saved.performance } : {}) };
}

export function CastMenu({ choice, change, name, showEmpty }: {showEmpty?:boolean; choice?: CastChoice; change: (c?: CastChoice) => void; name: string}) {
  const m = castMessages[useI18n().language];
  const [saved, setSaved] = useState<CastChoice>();
  const home = dreamHomeMessages[useI18n().language];
  const [removed,setRemoved] = useState(false);
  const [loaded,setLoaded] = useState(false);
  const [worlds,setWorlds] = useState<CastOption[]>([]);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    listCasts().then(r => {
      if (!live) return;
      if (!Array.isArray(r?.worlds)) { setFailed(true); return; }
      const homes = new Set(Array.isArray(r.homes) ? r.homes.map(h => h?.world) : []);
      setWorlds(r.worlds.filter(w => !homes.has(w.world)));
      setLoaded(true);
    }).catch(() => { if (live) setFailed(true); });
    return () => {live = false;};
  }, []);
  const active = worlds.find(w => w.world === choice?.world);
  useEffect(() => {
    if (choice && ((loaded && !active) || failed)) {
      setRemoved(true);
      change(undefined);
    }
  }, [loaded, failed, active, choice, change]);
  if (failed) return <small>{m.missing}</small>;
  if (!worlds.length) return (showEmpty || removed) && loaded ? <small role="status">{removed ? home.missing : home.empty}</small> : null;
  const selected = active?.performances?.find(p => p.id === choice?.performance);
  const key = active && choiceKey(active.world);
  const show = (s:string) => s.replace(/{{\s*char\s*}}/gi, () => name);
  return <div style={{display:'grid',gap:8,maxWidth:'100%',maxHeight:'40vh',overflowY:'auto',fontSize:13,overflowWrap:'anywhere'}}>
    {removed && <small role="status">{home.missing}</small>}
    {showEmpty && <small>{home.selected}</small>}
    <select aria-label={m.title} value={active?.world || ''} onChange={e => {
      const w = worlds.find(v => v.world === e.target.value);
      setRemoved(false);
      change(w ? restoreChoice(w) : undefined);
    }}>
      <option value="">{m.choose}</option>
      {worlds.map(w => <option key={w.world} value={w.world}>{w.label}{worlds.filter(item => item.label === w.label).length > 1 ? ' · ' + w.world.slice(5,11) : ''}</option>)}
    </select>
    {active && choice && <>
      {!!active.performances?.length && <>
        <select aria-label={m.performance} value={selected?.id ?? ''} onChange={event => {
          const performance = active.performances?.find(p => p.id === event.target.value);
          const { performance: previous, ...base } = choice;
          change(performance ? { ...base, performance: performance.id } : base);
        }}>
          <option value="">{m.defaultPerformance}</option>
          {active.performances.map(p => <option key={p.id} value={p.id}>{m['as_' + p.id]}</option>)}
        </select>
        {selected && <div aria-live="polite" style={{lineHeight:1.65}}>
          <strong>{show(selected.identity)}</strong>
          <div>{m[selected.relationship]} · {selected.memory ? m.memoryOn : m.memoryOff}</div>
          <div>{selected.lucid ? m.lucid : m.unaware} · {selected.recall ? m.recallOn : m.recallOff}</div>
          <div>{m.abilities} · {selected.capabilities.map(k => m[k]).filter(Boolean).join(' / ') || m.textOnly}</div>
        </div>}
      </>}
      {active.openings.length > 0 && <select aria-label={m.open} value={choice.opening}
        onChange={e => change({...choice,opening:e.target.value})}>
        <option value="">{m.free}</option>
        {active.openings.map(o => <option key={o.ref} value={o.ref}>{show(o.text).slice(0,60)}</option>)}
      </select>}
      <div>{show(active.openings.find(o => o.ref === choice.opening)?.text || '')}</div>
      {active.traits.map(t => <label key={t.ref}><input type="checkbox" checked={choice.traits.includes(t.ref)}
        onChange={e => change({...choice,traits:e.target.checked ? [...choice.traits,t.ref] : choice.traits.filter(v => v !== t.ref)})} />
        {show(t.text)}</label>)}
      {!!active.performances?.length && <button type="button" disabled={!key || saved === choice}
        style={{borderColor:'var(--dt-border-soft)'}} onClick={() => {
          if (key && key === choiceKey(active.world)) {
            setUIPref(key, choice);
            setSaved(choice);
          }
        }}>{!key ? m.noCharacter : saved === choice ? m.savedChoice : m.saveChoice}</button>}
    </>}
  </div>;
}
