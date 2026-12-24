import { useState } from 'react';
import type { SceneCard, SceneAction } from '../../../shared/api/sceneCard';
import { sceneMessages } from '../../../shared/i18n/sceneMessages';
import { useI18n } from '../../../shared/i18n';

export function DreamSceneCard({card,disabled,fill,act}: {card:SceneCard; disabled?:boolean;
  fill?:(s:string)=>void; act?:(s:string,a:SceneAction)=>void}) {
  const m = sceneMessages[useI18n().language];
  return <details className="dream-scene-card" style={{maxHeight:'26vh',overflow:'auto',flexShrink:0,
    fontSize:13,padding:'7px 16px',borderBottom:'1px solid var(--dt-border-soft)',color:'var(--dt-ink-2)',
    position:'relative',zIndex:2,background:'var(--dt-surface-2)'}}>
    <summary style={{cursor:'pointer'}}>{[card.chapter,card.location,card.time].filter(Boolean).join(' · ')} · {m.inspect}</summary>
    <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',paddingBlock:8}}>
      {card.status.map((s,i)=><span key={i}>{s.label} · {s.value}</span>)}
      {card.choices.map(c=><button type="button" className="dream-prefs__toggle" key={c.id} disabled={disabled}
        onClick={()=>{
          if(c.action==='fill') fill?.(c.text);
          else if(card.token && card.dream_id) act?.(c.text,{dream_id:card.dream_id,
            choice:{turn:card.turn,token:card.token,id:c.id}});
        }}>{c.label}{c.action==='send'?' ↗':c.action==='fill'?' ✎':''}</button>)}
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
