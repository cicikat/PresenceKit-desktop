import { useState } from 'react';
import { previewDream, reviseDream } from '../../../shared/api/dream';
import { useI18n } from '../../../shared/i18n';

export function SessionChoices({state, mode, active, choices, update, refresh, preview}: {
  preview: Record<string,unknown>;
  state: import("../../../shared/api/dream-types").DreamState; mode:string; active:boolean;
  choices: Record<string,string|boolean>; update:(next:Record<string,string|boolean>)=>void; refresh:()=>void;
}) {
  const {t} = useI18n();
  const [changes, setChanges] = useState<Record<string,string|boolean>>({});
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState(false);
  const [projection,setProjection] = useState<{key:string;values:Record<string,string|boolean>}>();
  const previewKey = JSON.stringify([preview,choices]);
  const spec = state.session_spec;
  const values = active ? {...spec?.effective,...changes} : choices;
  const change = (key:string, value:string|boolean) => {
    const next = {...(active ? changes : choices), [key]:value};
    if (value === '') delete next[key];
    if (active) setChanges(next);
    else update(next);
  };
  return <details style={{position:'relative'}}>
    <summary style={{cursor:'pointer'}}>{t('dream.session.title')}</summary>
    <div style={{position:'absolute',right:0,top:'100%',zIndex:20,padding:16,width:'min(340px,75vw)',
      maxHeight:'65vh',overflow:'auto',borderRadius:12,background:'var(--dt-surface-2,Canvas)',color:'var(--dt-ink,CanvasText)',
      boxShadow:'0 8px 32px #0004',display:'grid',gap:10}}>
      {state.session_fields?.filter(f=>f.modes.includes(mode) &&
        (f.key !== 'relationship_text' || values.relationship === 'custom')).map(f=>{
        const value = String(values[f.key] ?? '');
        const opts = f.flag ? {true:t('dream.session.on'),false:t('dream.session.off')} : f.options;
        return <label key={f.key} style={{display:'grid',gridTemplateColumns:'1fr 1.65fr',gap:8}}>
          {f.label}
          {active && !f.live ? <span>{opts?.[value] ?? value}</span> : opts ?
            <select disabled={saving} value={value} onChange={ev=>change(f.key,
              f.flag && ev.target.value ? ev.target.value === 'true' : ev.target.value)}>
              {!active && <option value="">{t('dream.session.inherit')}</option>}
              {Object.entries(opts).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select> : <input value={value} onChange={ev=>change(f.key,ev.target.value)}/>}
        </label>;
      })}
      {!active && <button type="button" onClick={async()=>{
        try {
          const result = await previewDream({...preview,session_choices:Object.fromEntries(Object.entries(choices)
            .filter(([key])=>state.session_fields?.some(f=>f.key===key && f.modes.includes(mode))))});
          setProjection({key:previewKey,values:result.session_spec.effective}); setError(false);
        } catch { setError(true); setProjection(undefined); }
      }}>{t('dream.session.preview')}</button>}
      {!active && projection?.key === previewKey && state.session_fields?.filter(f=>f.modes.includes(mode)
        && projection.values[f.key] !== undefined).map(f=>{
          const v = projection.values[f.key];
          return <span key={f.key}>{f.label} · {typeof v==='boolean' ? t(v?'dream.session.on':'dream.session.off') : f.options?.[v] ?? v}</span>;
      })}
      {active && state.suggestion?.route && <span>{state.suggestion.route}</span>}
      {active && spec && Object.keys(changes).length>0 && <button disabled={saving} onClick={async()=>{
        setSaving(true);
        try {
          await reviseDream({dream_id:state.dream_id,revision:spec.revision,changes});
          setError(false); setChanges({});
        } catch { setError(true); }
        finally { setSaving(false); refresh(); }
      }}>{t('dream.session.apply')} · {t('dream.session.live')}</button>}
      {error && <span role="alert">{t('v5.dream.ui.failed')}</span>}
    </div>
  </details>;
}
