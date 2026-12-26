import { useId, useState } from 'react';
import { changeStoryPace } from '../../../shared/api/sceneCard';
import type { Ending, Gallery, StoryGraph, StoryPace } from '../../../shared/api/dreamGallery';
import { useI18n } from '../../../shared/i18n';
import { sceneMessages } from '../../../shared/i18n/sceneMessages';
import './dreamGallery.css';

// Only the three local compositions can be selected by a story.
function Landscape({ art }: { art: Ending['art'] }) {
  const sky = useId();
  const [top, horizon, distant, near] = {
    dawn: ['#465984','#ffcd96','#997386','#343650'],
    moon: ['#13162f','#6a77a6','#3a4069','#171b36'],
    rain: ['#45485e','#afbac2','#636d82','#222b40'],
  }[art];
  return <svg viewBox="0 0 400 178" aria-hidden="true">
    <defs>
      <linearGradient id={sky} x2="0" y2="1">
        <stop stopColor={top}/><stop offset="1" stopColor={horizon}/>
      </linearGradient>
    </defs>
    <path fill={'url(#'+sky+')'} d="M0 0H400V178H0z"/>
    {art === 'moon' && <>
      <path fill="#fff0cb" d="M278 19a31 31 0 1 0 34 42q-43 4-34-42"/>
      {[31,64,108,164,190,223,304,337,376].map(x =>
        <circle key={x} cx={x} cy={9+x*7%62} r={x%3===1?1.4:.85} fill="#f9e7be"/>)}
    </>}
    {art === 'dawn' && <>
      <circle cx="148" cy="115" r="45" fill="#ffdda1" opacity=".28"/>
      <circle cx="148" cy="115" r="31" fill="#fff2cc"/>
      <path fill="none" stroke={near} strokeWidth="1.6" d="M208 53q8-3 13 4q4-8 12-7M246 38q5-2 9 3q4-6 9-5"/>
    </>}
    <path fill={distant} d="M0 105L54 75l46 28 23-7 49 28 78-36 42 19 80-33 28 9v71H0z"/>
    <path fill={near} d="M0 110Q95 145 224 135T400 102V178H0z"/>
    {art === 'dawn' ? <>
      <path fill="#efb87f" d="M262 131q-83 8-40 15t-61 32h-53q134-21 99-27t55-20"/>
      <path fill={near} d="M250 133v-26h-9l26-23 27 23h-9v27zm58 2v-21h-11l14-24 14 24h-11v21z"/>
      <path fill="#ffe8aa" d="M260 111h11v12h-11z"/>
    </> : <>
      <path fill={near} d="M50 135V90H40L67 55l26 35H84v15h22V81h-8l35-34 34 34h-9v24h20V87h-6l17-32 18 32h-6v50z"/>
      {[62,119,135,185].map(x => <path key={x} fill="#f9d592" d={'M'+x+' 96h7v12h-7z'}/>)}
      <path stroke={horizon} opacity=".48" strokeWidth="2" d="M0 148h119m29 7h115m-60 10h156m-302 3h45"/>
    </>}
    {art === 'rain' && Array.from({length:68},(_,i)=>
      <path key={i} d={'M'+(i*67%410)+' '+(i*47%171)+'l-6 15'} stroke="#e1f0f8" opacity=".35"/>)}
  </svg>;
}

function EndingPage({ entry }: { entry: Ending }) {
  const m = sceneMessages[useI18n().language];
  return <article className="dream-ending">
    <Landscape art={entry.art}/>
    <div><small>{m[entry.kind]}</small><h3>{entry.title}</h3><p>{entry.text}</p></div>
  </article>;
}

export function EndingShelf({ gallery }: { gallery: Gallery }) {
  const m = sceneMessages[useI18n().language];
  const [id, setId] = useState('');
  const selected = gallery.endings.find(e => e.id === id) ?? gallery.endings[0];
  if (!selected) return null;
  return <details className="dream-gallery">
    <summary><span>{m.gallery}</span> · {gallery.endings.length}</summary>
    {gallery.endings.length > 1 && <div className="dream-gallery__tabs">
      {gallery.endings.map(entry => <button type="button" key={entry.id}
        aria-pressed={entry.id === selected.id} onClick={() => setId(entry.id)}>{entry.title}</button>)}
    </div>}
    <EndingPage entry={selected}/>
    {gallery.rewards.length > 0 && <small>{m.unlocked} · {gallery.rewards.join(' · ')}</small>}
  </details>;
}

export function StoryProgress({ graph, session, refresh, disabled }: {
  graph: StoryGraph; session: string; refresh: () => void; disabled: boolean;
}) {
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const pace = graph.pace;
  async function update(value: StoryPace) {
    if (!session || busy || disabled) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = await changeStoryPace(session,value);
      if (result.dream_id !== session || !result.pace) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      refresh();
    }
  }
  const m = sceneMessages[useI18n().language];
  if (!pace && !graph.read && !graph.clues.length && !graph.items.length && !graph.hint && !graph.ending) return null;
  return <section className="dream-route">
    {pace && <div className="dream-route__notes">
      <label>{m.pace} <select disabled={busy || disabled} value={pace.mode}
        onChange={e=>void update({...pace, mode:e.target.value as StoryPace['mode']})}>
        {(['free','guided','strict'] as const).map(k=><option key={k} value={k}>{m[k]}</option>)}
      </select></label>
      <button className="dream-prefs__toggle" type="button" disabled={busy || disabled}
        onClick={()=>void update({...pace, paused:!pace.paused})}>{pace.paused ? m.resumePlot : m.pausePlot}</button>
      {failed && <span role="alert">{m.paceError}</span>}
    </div>}
    {graph.ending && <details open className="dream-gallery">
      <summary>{m[graph.ending.kind]}</summary>
      <EndingPage entry={graph.ending}/>
    </details>}
    <div className="dream-route__notes">
      {graph.read && <strong>{m.known}</strong>}
      {!!graph.items.length && <span>{m.items} · {graph.items.join(' · ')}</span>}
      {!!graph.clues.length && <span>{m.evidence} · {graph.clues.join(' · ')}</span>}
      {graph.hint && <span role="status">{graph.hint}</span>}
    </div>
  </section>;
}
