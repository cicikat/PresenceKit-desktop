import {useEffect, useState} from 'react';
import {captureRealitySession, invokeGated, isRealitySessionCurrent} from '../../../shared/api/authGate';
import type {RealitySessionSnapshot} from '../../../shared/api/sessionScope';
import {onClientConfigChange} from '../../../shared/api/config';
import {subscribeActiveCharacter} from '../../../shared/activeCharacter';
import {wsClient} from '../../../shared/api/ws';
import type {ChatMsg} from '../chatPanelUtils';
import {BubbleContextMenu} from './BubbleContextMenu';
import './bubbleMood.css';

type Row = {turn:string; side:string; index:number; text:string; anchor:string; version:number; emoji:string};
type Snapshot = {rows:Row[]; palette:string[]; scope:RealitySessionSnapshot};

export function useMoods(messages:ChatMsg[]) {
  const [snapshot,set] = useState<Snapshot>();
  const key = JSON.stringify([...new Set(messages.flatMap(m=>m.turnId ? [m.turnId] : []))]);
  useEffect(()=>{
    let generation=0;
    const sync = async ()=>{
      const id=++generation;
      const turns:string[]=JSON.parse(key);
      if(!turns.length){ set(undefined); return; }
      try {
        const scope=await captureRealitySession();
        const rows:Row[]=[];
        let palette:string[]=[];
        for(let i=0;i<turns.length && generation===id;i+=64){
          const data=await invokeGated('conversation_request',{action:'moods',identifier:'',
            body:{turns:turns.slice(i,i+64)}},scope) as Snapshot;
          rows.push(...data.rows);
          palette=data.palette;
        }
        if(await isRealitySessionCurrent(scope) && generation===id) set({scope,rows,palette});
      } catch { if(generation===id) set(undefined); }
    };
    void sync();
    const off=wsClient.on('conversation_changed',sync);
    const reset=()=>{set(undefined);void sync();};
    const identity=subscribeActiveCharacter(reset);
    const config=onClientConfigChange(reset);
    const reconnect=wsClient.on('state',state=>{if(state==='connected')void sync();});
    window.addEventListener('focus',sync);
    window.addEventListener('moods-refresh',sync);
    return ()=>{generation++;identity();config();reconnect();off();window.removeEventListener('focus',sync);window.removeEventListener('moods-refresh',sync);};
  },[key]);
  return snapshot;
}

export function BubbleMood({msg,data,siblings}:{msg:ChatMsg;data?:Snapshot;siblings:ChatMsg[]}) {
  const [pos,open]=useState<{x:number;y:number}>();
  const [more,expand]=useState(false);
  const [error,fail]=useState(false);
  const [busy,wait]=useState(false);
  useEffect(()=>{
    if(!pos)return;
    const close=()=>open(undefined);
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close();};
    window.addEventListener('mousedown',close);
    window.addEventListener('keydown',key);
    return ()=>{window.removeEventListener('mousedown',close);window.removeEventListener('keydown',key);};
  },[pos]);
  if(!data || !msg.turnId || (msg.isStreaming && !msg.streamingDone))return null;
  const parts=data.rows.filter(r=>r.turn===msg.turnId && r.side===msg.role);
  const group=siblings.filter(m=>m.turnId===msg.turnId && m.role===msg.role && m.text.trim());
  if(!parts.length || group.length!==parts.length || group.some((m,i)=>parts[i]?.index!==i ||
    parts[i].text!==(m.segmentedContent??m.text).trim())) return null;
  const row=parts[group.findIndex(m=>m.id===msg.id)];
  if(!row)return null;
  if(msg.role==='user')return row.emoji ? <span className="bubble-response" title="角色留下的心情">{row.emoji}</span> : null;
  const choose=async (emoji:string)=>{
    if(busy)return;
    wait(true);
    try{
      if(!await isRealitySessionCurrent(data.scope))throw Error();
      await invokeGated('conversation_request',{action:'moods',identifier:'',body:{
        turn:row.turn,anchor:row.anchor,version:row.version,op:crypto.randomUUID(),emoji:row.emoji===emoji?'':emoji}},data.scope);
      open(undefined);fail(false);
    }catch{fail(true);}
    finally{wait(false);window.dispatchEvent(new Event('moods-refresh'));}
  };
  return <><button className={'bubble-mood '+(row.emoji?'selected':'')} id={'mood-'+msg.id}
    title={row.emoji?'你留下的心情 · 点击更换或撤回':'留下心情'} aria-label="留下心情"
    onClick={e=>{const r=e.currentTarget.getBoundingClientRect();expand(false);open({x:r.left,y:r.bottom});}}>
    {row.emoji || '☺'}</button>
    {pos && <BubbleContextMenu {...pos}><div className="mood-palette">
      {data.palette.slice(0,more?undefined:6).map(face=><button role="menuitem" key={face}
        disabled={busy} aria-pressed={row.emoji===face} onClick={()=>void choose(face)}>{face}</button>)}
      {!more && <button aria-label="更多表情" onClick={()=>expand(true)}>＋</button>}
      {error && <small role="alert">未保存，请重新选择</small>}
    </div></BubbleContextMenu>}</>;
}
