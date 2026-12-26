import { useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import { dreamHomeMessages } from '../../../shared/i18n/dreamHomeMessages';
import type { DreamState } from '../../../shared/api/dream-types';
import { EndingShelf } from './DreamGallery';
import './dreamHome.css';

export type HomeLinks = {
  worlds: () => void;
  replay: () => void;
  galleries?: DreamState['galleries'];
};

export function DreamHome({links, start, cast, stories, session, resume, name}: {
  links: HomeLinks;
  start?: () => void;
  cast?: () => void;
  stories?: () => void;
  session?: DreamState;
  resume?: () => void;
  name?: string;
}) {
  const {t, language} = useI18n();
  const m = dreamHomeMessages[language];
  const [open,setOpen] = useState(false);
  const shelves = Object.entries(links.galleries ?? {}).filter(([,g]) => g.endings.length);
  const mode = session?.dream_mode ?? session?.mode;
  const modeName = mode === 'sandbox' ? t('v5.dream.ui.solo') : mode === 'scenario' ? t('v5.dream.ui.scenario')
    : mode === 'mirror' ? t('v5.dream.ui.mirror') : mode === 'rpg' ? t('v5.dream.ui.rpg') : m.unknown;
  const turn = session?.scene_card?.turn ?? session?.scenario?.stage_turns ?? session?.stage_turns;
  return <div className="dream-home">
    {session && <>
      <h1>{name} · {modeName}</h1>
      <p>{[session.scene_label, session.scenario?.current_stage_id ?? session.current_stage_id,
        turn != null && m.turned + ' ' + turn, session.dream_id && m.branch + ' ' + session.dream_id.slice(-8)]
        .filter(Boolean).join(' · ')}</p>
    </>}
    <nav aria-label={m.home}>
      {session?.dream_id && resume && <button type="button" autoFocus className="dream-home__resume" onClick={resume}>{m.resume}</button>}
      {start && <button type="button" onClick={start}>{m.start}</button>}
      <button type="button" onClick={links.worlds}>{m.worlds}</button>
      {stories && <button type="button" onClick={stories}>{m.stories}</button>}
      {cast && <button type="button" onClick={cast}>{m.cast}</button>}
      <button type="button" onClick={links.replay}>{m.replay}</button>
      {!!shelves.length && <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{m.memories}</button>}
    </nav>
    {open && shelves.map(([id,gallery]) => <section key={id}>
      <strong>{id}</strong>
      <EndingShelf gallery={gallery}/>
    </section>)}
  </div>;
}
