import { useState, useLayoutEffect } from 'react';
import { sceneHost } from '../sceneHost';
import { hostMessages } from '../../../shared/i18n/hostMessages';
import type { SceneCard, SceneAction } from '../../../shared/api/sceneCard';
import { sceneMessages } from '../../../shared/i18n/sceneMessages';
import { useI18n } from '../../../shared/i18n';

export function DreamSceneCard({card,disabled,fill,act,session='',messages=[]}: {card:SceneCard; disabled?:boolean;
  session?:string; messages?:{role:string;text:string}[];
  fill?:(s:string)=>void; act?:(s:string,a:SceneAction)=>void}) {
  const m = sceneMessages[useI18n().language];
  const h = hostMessages[useI18n().language];
  const [paper,setPaper] = useState(false);
  const [hidden,setHidden] = useState(false);
  const [expired,setExpired] = useState(false);
  const [host,setHost] = useState(() => sceneHost(card,session,messages));
  useLayoutEffect(()=>{
    const next = sceneHost(card,session,messages);
    setHost(next);
    setExpired(false);
    return () => next.revoke();
  },[card.token,session,hidden]);
  if(hidden) return <button className="dream-prefs__toggle" onClick={()=>setHidden(false)}>{h.show}</button>;
  return <details className="dream-scene-card" style={{maxHeight:'26vh',overflow:'auto',flexShrink:0,
    fontSize:13,padding:'7px 16px',borderBottom:'1px solid var(--dt-border-soft)',color:'var(--dt-ink-2)',
    position:'relative',zIndex:2,background:paper?'var(--dt-surface-1)':'var(--dt-surface-2)',fontFamily:paper?'var(--font-serif)':'inherit'}}>
    <summary style={{cursor:'pointer'}}>{[card.chapter,card.location,card.time].filter(Boolean).join(' · ')} · {m.inspect}</summary>
    <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',paddingBlock:8}}>
      {card.status.map((s,i)=><span key={i}>{s.label} · {s.value}</span>)}
      {card.choices.map(c=><button type="button" className="dream-prefs__toggle" key={c.id} disabled={disabled}
        onClick={()=>{
          if(!card.token || !card.dream_id) return;
          const request = {dream_id:card.dream_id,choice:{turn:card.turn,token:card.token,id:c.id}};
          const selected = host.select(request);
          if(!selected) return setExpired(true);
          if(selected.action==='fill') fill?.(selected.text);
          else act?.(selected.text,request);
        }}>{c.label} · {h[c.action==='fill'?'draft':c.action]}</button>)}
      <button className="dream-prefs__toggle" onClick={()=>setPaper(!paper)}>{h.skin}</button>
      <button className="dream-prefs__toggle" onClick={()=>{host.revoke();setHidden(true);}}>{h.hide}</button>
      {expired && <span role="alert">{h.stale}</span>}
      {host.view().length>0 && <details><summary>{h.last}</summary>
        {host.view().map((line,i)=><p key={i}>{line.text}</p>)}</details>}
    </div>
  </details>;
}

export function ForkMenu({turns, fork, blocked}: {turns:number[]; fork?:(t:number)=>Promise<void>; blocked:boolean}) {
  const m = sceneMessages[useI18n().language];
  const [turn,setTurn] = useState(turns[0]);
  const [confirm,setConfirm] = useState(false);
  const [failed,setFailed] = useState(false);
  const [busy,setBusy] = useState(false);
  if(!turns.length || blocked) return <small style={{paddingInline:18}}>{blocked?m.end:m.locked}</small>;
  return <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',padding:'8px 18px',fontSize:13}}>
    <label>{m.turn} <select disabled={busy} value={turn} onChange={e=>{setTurn(Number(e.target.value));setConfirm(false);}}>
      {turns.map(n=><option key={n} value={n}>{n}</option>)}
    </select></label>
    {confirm && <><span>{m.keep}</span><button disabled={busy} onClick={()=>setConfirm(false)}>{m.cancel}</button></>}
    <button className="dream-prefs__toggle" disabled={busy} onClick={async()=>{
      if(!confirm) return setConfirm(true);
      setBusy(true);
      try { await fork?.(turn); } catch { setFailed(true); } finally { setBusy(false); }
    }}>{confirm ? m.start : m.branch}</button>
    {failed && <span role="alert">{m.failed}</span>}
  </div>;
}
