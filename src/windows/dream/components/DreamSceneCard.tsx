import { createDraftAdapter } from '../draftAdapter';
import { SceneTemplate } from './SceneTemplate';
import { useState, useLayoutEffect, useRef } from 'react';
import { sceneHost } from '../sceneHost';
import { hostMessages } from '../../../shared/i18n/hostMessages';
import type { SceneCard, SceneAction } from '../../../shared/api/sceneCard';
import { sceneMessages } from '../../../shared/i18n/sceneMessages';
import { useI18n } from '../../../shared/i18n';

function CardDraft({card, session, fill}: {card: SceneCard; session: string; fill: (text: string) => void}) {
  const h = hostMessages[useI18n().language];
  const active = useRef<ReturnType<typeof createDraftAdapter> | null>(null);
  const [status, setStatus] = useState('');
  const expires = Number(card.token?.split('.')[0]) * 1000;
  function stop() {
    const old = active.current;
    active.current = null;
    old?.revoke();
  }
  useLayoutEffect(() => {
    let timer: number;
    function check() {
      const delay = expires - Date.now();
      if (delay > 0) timer = window.setTimeout(check, Math.min(delay, 2147483647));
      else { stop(); setStatus('adapter_expired'); }
    }
    check();
    return () => { window.clearTimeout(timer); stop(); };
  }, [expires]);
  async function run() {
    const current = active.current;
    if (!current || status !== 'authorized') return;
    setStatus('adapterBusy');
    const result = await current.run(card, session);
    if (active.current !== current) return;
    stop();
    if (Date.now() >= expires) return setStatus('adapter_expired');
    if ('reason' in result) return setStatus('adapter_' + result.reason);
    fill(result.text);
    setStatus('adapterDone');
  }
  return <div className="dream-card-adapter" style={{display:'flex', gap:8, flexWrap:'wrap', alignItems:'center'}}>
    <small>{h.adapterNotice}</small>
    {status === 'authorized' || status === 'adapterBusy' ? <>
      <button className="dream-prefs__toggle" type="button" disabled={status === 'adapterBusy'} onClick={run}>{h.adapterRun}</button>
      <button className="dream-prefs__toggle" type="button" onClick={() => { stop(); setStatus('adapter_revoked'); }}>{h.adapterCancel}</button>
    </> : <button className="dream-prefs__toggle" type="button" disabled={status === 'adapter_expired'} onClick={() => {
      if (Date.now() >= expires) return setStatus('adapter_expired');
      active.current = createDraftAdapter(card, session);
      setStatus('authorized');
    }}>{h.adapterAllow}</button>}
    {status && status !== 'authorized' && <small role="status">{h[status]}</small>}
  </div>;
}

export function DreamSceneCard({card,disabled,fill,act,save,session='',messages=[]}: {card:SceneCard; disabled?:boolean;
  session?:string; messages?:{role:string;text:string}[];
  save?:(a:SceneAction)=>Promise<boolean>;
  fill?:(s:string)=>void; act?:(s:string,a:SceneAction)=>void}) {
  const m = sceneMessages[useI18n().language];
  const h = hostMessages[useI18n().language];
  const [rich,setRich] = useState(true);
  const [elapsed,setElapsed] = useState<number>();
  const started = useRef<number | undefined>(undefined);
  const [click,setClick] = useState(0);
  function timed() {
    started.current = performance.now();
    setClick(n => n + 1);
  }
  useLayoutEffect(() => {
    if (started.current !== undefined) setElapsed(Math.max(0, performance.now() - started.current));
  }, [click]);
  const [nativeUse, setNativeUse] = useState(0);
  const [paper,setPaper] = useState(false);
  const [hidden,setHidden] = useState(false);
  const [result,setResult] = useState<{turn:number; ok:boolean}>();
  const [expired,setExpired] = useState(false);
  const [host,setHost] = useState(() => sceneHost(card,session,messages));
  useLayoutEffect(()=>{
    const next = sceneHost(card,session,messages);
    setHost(next);
    setExpired(false);
    return () => next.revoke();
  },[card.token,session,hidden]);
  const choices = card.choices.map(c=><button type="button" className="dream-prefs__toggle" key={c.id} disabled={disabled}
        onClick={()=>{
          if(!card.token || !card.dream_id) return;
          const request = {dream_id:card.dream_id,choice:{turn:card.turn,token:card.token,id:c.id}};
          const selected = host.select(request);
          if(!selected) return setExpired(true);
          timed();
          setNativeUse(n => n + 1);
          setResult(undefined);
          if(selected.action==='fill') fill?.(selected.text);
          else act?.(selected.text,request);
        }}>{c.label} · {h[c.action==='fill'?'draft':c.action]}</button>);
  if(hidden) return <button className="dream-prefs__toggle" onClick={()=>setHidden(false)}>{h.show}</button>;
  return <details className="dream-scene-card" style={{maxHeight:'26vh',overflow:'auto',flexShrink:0,
    fontSize:13,padding:'7px 16px',borderBottom:'1px solid var(--dt-border-soft)',color:'var(--dt-ink-2)',
    position:'relative',zIndex:2,background:paper?'var(--dt-surface-1)':'var(--dt-surface-2)',fontFamily:paper?'var(--font-serif)':'inherit'}}>
    <summary style={{cursor:'pointer'}}>{[card.chapter,card.location,card.time].filter(Boolean).join(' · ')} · {m.inspect}</summary>
    {!!card.choices.length && <>
      {fill && !disabled && card.draft_adapter && card.token && card.dream_id === session && session &&
        <CardDraft key={JSON.stringify([session, card.turn, card.token, card.draft_adapter.rows, nativeUse])}
          card={card} session={session} fill={fill} />}
      {rich ? <SceneTemplate key={card.turn} card={card} choices={choices} timed={timed}/> : <small>{h.plain}</small>}
      <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
        {card.presentation && <button className="dream-prefs__toggle" onClick={()=>{timed();setRich(!rich);}}>{rich?h.off:h.on}</button>}
        <small>{card.ignoredMvu ? h.mvu : h.supported}</small>
        {elapsed !== undefined && <small className="dream-card-duration">{h.duration} · {elapsed.toFixed(1)} ms</small>}
      </div>
    </>}
    <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',paddingBlock:8}}>
      {card.status.map((s,i)=><span key={i}>{s.label} · {s.value}</span>)}
      {choices}
      {save && card.can_save && card.dream_id === session && <><button type="button"
        className="dream-prefs__toggle" disabled={disabled} onClick={async()=>{
          if(!card.token || Number(card.token.split('.')[0])*1000<=Date.now()) return setExpired(true);
          setResult(undefined);
          const ok = await save({dream_id:session,choice:{turn:card.turn,token:card.token,id:'save'}});
          setResult({turn:card.turn,ok});
        }}>{m.save}</button>
        {result?.turn===card.turn && <span role="status">{result.ok ? m.saved : m.saveFailed}</span>}
      </>}
      <button className="dream-prefs__toggle" onClick={()=>setPaper(!paper)}>{h.skin}</button>
      <button className="dream-prefs__toggle" onClick={()=>{host.revoke();setHidden(true);}}>{h.hide}</button>
      {expired && <span role="alert">{h.stale}</span>}
      {host.view().length>0 && <details><summary>{h.last}</summary>
        {host.view().map((line,i)=><p key={i}>{line.text}</p>)}</details>}
    </div>
  </details>;
}

export function ForkMenu({turns, saves=[], fork, blocked}: {turns:number[]; saves?:{turn:number;slot:number}[];
  fork?:(t:number,slot?:number)=>Promise<void>; blocked:boolean}) {
  const m = sceneMessages[useI18n().language];
  const options = [...turns.map(turn=>({turn,slot:undefined})), ...saves]
    .map(point=>({...point,id:point.turn+'-'+(point.slot ?? 0)}));
  const [selection,setSelection] = useState(options[0]?.id);
  const selected = options.find(o=>o.id===selection) ?? options[0];
  const [confirm,setConfirm] = useState(false);
  const [failed,setFailed] = useState(false);
  const [busy,setBusy] = useState(false);
  if(!selected || blocked) return <small style={{paddingInline:18}}>{blocked?m.end:m.locked}</small>;
  return <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',padding:'8px 18px',fontSize:13}}>
    <label>{m.chooseSave} <select disabled={busy} value={selected.id}
      onChange={e=>{setSelection(e.target.value);setConfirm(false);setFailed(false);}}>
      {options.map(o=><option key={o.id} value={o.id}>
        {(o.slot ? m.manualSave : m.autoSave).replace('{turn}',String(o.turn)).replace('{slot}',String(o.slot))}
      </option>)}
    </select></label>
    {confirm && <><span>{m.keep}</span><button disabled={busy} onClick={()=>setConfirm(false)}>{m.cancel}</button></>}
    <button className="dream-prefs__toggle" disabled={busy} onClick={async()=>{
      if(!confirm) return setConfirm(true);
      setBusy(true);
      try { await fork?.(selected.turn, selected.slot); } catch { setFailed(true); } finally { setBusy(false); }
    }}>{confirm ? m.start : m.branch}</button>
    {failed && <span role="alert">{m.failed}</span>}
  </div>;
}
