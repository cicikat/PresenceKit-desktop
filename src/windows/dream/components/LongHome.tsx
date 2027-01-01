import { dreamHomeMessages } from '../../../shared/i18n/dreamHomeMessages';
import { useEffect, useRef, useState } from 'react';
import { listCasts, updateHome, type CastChoice, type HomeCommand } from '../../../shared/api/worldCast';
import { useI18n } from '../../../shared/i18n';
import { longHomeMessages } from '../../../shared/i18n/longHomeMessages';
import { enterHome, homeActions, validHome, type Residence } from '../longHome';

export function LongHome({current, enter, disabled}: {
  current?:string; enter?:(choice:CastChoice)=>void; disabled?:boolean;
}) {
  const { language } = useI18n();
  const m = longHomeMessages[language];
  const [homes,setHomes] = useState<Residence[]>();
  const [idea,setIdea] = useState('');
  const [selected,select] = useState('');
  const [opening,setOpening] = useState<0|1>(0);
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const writing = useRef(false);
  const generation = useRef(0);
  const creation = useRef<{idea:string;request_id:string}|undefined>(undefined);
  const home = homes?.find(h=>h.id===(current||selected)) ?? (!current && !selected ? homes?.[0] : undefined);

  async function refresh() {
    const check = ++generation.current;
    setBusy(true);
    try {
      const page = await listCasts();
      if (check!==generation.current) return;
      setHomes(page.homes_version===1 && Array.isArray(page.homes) ? page.homes.filter(validHome) : undefined);
      setFailed(false);
    } catch {
      if (check===generation.current) setFailed(true);
    } finally {
      if (check===generation.current) setBusy(false);
    }
  }
  useEffect(()=>{
    void refresh();
    return ()=>{generation.current++;};
  },[]);

  async function apply(action:HomeCommand['action']) {
    if (disabled || busy || failed || writing.current || (action!=='create' && !home)) return;
    const check = ++generation.current;
    writing.current=true;
    setBusy(true);
    try {
      let command:HomeCommand;
      if (action==='create') {
        const value=idea.trim();
        if (!value || current) return;
        if (creation.current?.idea!==value) creation.current={idea:value,request_id:crypto.randomUUID()};
        command={action,...creation.current};
      } else {
        command={action,id:home!.id,revision:home!.revision};
      }
      const {home:updated} = await updateHome(command);
      if (check!==generation.current) return;
      if (!validHome(updated) || (command.action!=='create' && updated.id!==command.id)) throw Error();
      setHomes(previous=>[updated,...(previous||[]).filter(item=>item.id!==updated.id)]);
      select(updated.id);
      if (action==='create') {
        setIdea('');
        setOpening(0);
        creation.current=undefined;
      }
    } catch {
      if (check===generation.current) setFailed(true);
    } finally {
      writing.current=false;
      if (check===generation.current) setBusy(false);
    }
  }
  if (!homes && !current) return null;
  return <details className="dream-long-home" style={{width:'min(100%, 610px)',marginInline:'auto',flexShrink:0,
    padding:'6px 12px',boxSizing:'border-box',color:'var(--dt-ink)',background:'var(--dt-surface-1)',
    maxHeight:current?'32vh':undefined,overflow:'auto',position:'relative',zIndex:2,fontSize:14,overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer'}}>{m.title}{home && ' · '+m.day.replace('{n}',String(home.day))}</summary>
    {!current && <p className="dream-cover__hint">{dreamHomeMessages[language].residence}</p>}
    <fieldset disabled={disabled||busy||failed} style={{minWidth:0,border:0,padding:6,display:'grid',gap:8}}>
      {enter && <>
        <small>{m.note}</small>
        <input aria-label={m.idea} placeholder={m.idea} maxLength={120} value={idea}
          onChange={event=>setIdea(event.target.value)}/>
        <button type="button" className="dream-prefs__toggle" disabled={!idea.trim()} onClick={()=>void apply('create')}>{m.create}</button>
        {!!homes?.length && <select aria-label={m.choose} value={home?.id||''} style={{maxWidth:'100%',minWidth:0}}
          onChange={event=>{select(event.target.value);setOpening(0);}}>
          {!home && <option value="" disabled>{m.choose}</option>}
          {homes.map((row,index)=><option value={row.id} key={row.id}>{index+1} · {row.idea} · {row.identity}</option>)}
        </select>}
      </>}
      {home ? <>
        <strong>{home.identity} · {home.house} · {home.weather}</strong>
        <div>{home.idea}</div>
        <div>{m.furniture} · {home.furniture.join(' / ')||m.none}</div>
        <div>{m.garden} · {home.plant}　{m.neighbor} · {home.neighbor}</div>
        <div>{m.schedule} · {home.schedule}</div>
        <small>{home.paused ? m.paused : home.offline==='daily'?m.timing:m.frozen}</small>
        <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
          {homeActions(home).map(action=><button type="button" className="dream-prefs__toggle"
            key={action} onClick={e=>{if(e.detail<=1) void apply(action);}}>{m[action]}</button>)}
        </div>
        {enter && <>
          <select aria-label={m.opening} style={{maxWidth:'100%',minWidth:0}} value={opening}
            onChange={event=>setOpening(event.target.value==='1'?1:0)}>
            {home.openings.map((line,i)=><option value={i} key={i}>{line}</option>)}
          </select>
          <button type="button" className="dream-prefs__toggle" disabled={home.paused}
            onClick={()=>enter(enterHome(home,opening))}>{m.enter}</button>
        </>}
      </> : current && !busy && <small>{m.unavailable}</small>}
    </fieldset>
    {failed && <small role="alert">{m.problem}</small>}
    <button type="button" className="dream-prefs__toggle" disabled={busy} onClick={()=>void refresh()}>{m.refresh}</button>
  </details>;
}
