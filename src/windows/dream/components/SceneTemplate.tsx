import { useState, type ReactNode } from 'react';
import type { SceneCard } from '../../../shared/api/sceneCard';
import { hostMessages } from '../../../shared/i18n/hostMessages';
import { useI18n } from '../../../shared/i18n';

const templates = {
  'station-v1': '<strong style="letter-spacing:0.08em">{{location}}</strong><span>{{time}}</span><div>{{status}}</div>',
  'journal-v1': '<strong style="font-weight:600">{{chapter}}</strong><span>{{location}}</span><span>{{time}}</span><div>{{status}}</div>',
};
const styles = {
  'letter-spacing:0.08em': {letterSpacing:'0.08em'},
  'font-weight:600': {fontWeight:600},
};

// Parse only built-in leaf elements. Bound strings are React children, never markup.
export function compileTemplate(source: string, card: SceneCard) {
  if (!source || source.length > 512) return;
  const fields = {chapter:card.chapter, location:card.location, time:card.time,
    status:card.status.map(s => s.label + ' · ' + s.value).join('  /  ')};
  const nodes: ReactNode[] = [];
  while (source) {
    const match = /^<(strong|span|div)(?: style="(letter-spacing:0\.08em|font-weight:600)")?>{{(chapter|location|time|status)}}<\/\1>/.exec(source);
    if (!match || nodes.length >= 8) return;
    const Tag = match[1] as 'strong'|'span'|'div';
    nodes.push(<Tag key={nodes.length} style={styles[match[2] as keyof typeof styles]}>
      {fields[match[3] as keyof typeof fields]}
    </Tag>);
    source = source.slice(match[0].length);
  }
  return nodes;
}

export function SceneTemplate({card, choices, timed}: {
  card:SceneCard; choices:ReactNode; timed:()=>void;
}) {
  const h = hostMessages[useI18n().language];
  const [page,setPage] = useState<'start'|'ticket'|'platform'|'story'>('start');
  if (!card.presentation) return <small>{card.unsupportedTemplate ? h.unsupported : h.missing}</small>;
  const nodes = compileTemplate(templates[card.presentation],card);
  if (!nodes) return <small>{h.failed}</small>;
  const station = card.presentation === 'station-v1';
  const actions = !station || page === 'platform';
  return <section className="dream-card-template" style={{padding:10,border:'1px dashed var(--dt-border-soft)',
    display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',borderRadius:8,overflowWrap:'anywhere'}}>
    {page === 'ticket' ? <div style={{padding:'8px 14px',borderInline:'3px double currentColor',
      background:'var(--dt-surface-1)',display:'grid',gap:4}}>
      <strong>{h.ticket} · {card.chapter}</strong>
      <span>{card.location} → {h.platformTitle} · {card.time}</span>
      {card.status.map((s,i)=><span key={i}>{s.label} · {s.value}</span>)}
    </div> : page === 'platform' ? <strong>{h.platformTitle} · {card.time}</strong> :
      page === 'start' && nodes}
    {station && <button type="button" className="dream-prefs__toggle" onClick={()=>{
      timed();
      setPage(page === 'ticket' ? 'platform' : page === 'platform' ? 'story' : 'ticket');
    }}>{page === 'ticket' ? h.platform : page === 'platform' ? h.back : page === 'story' ? h.revisit : h.ticket}</button>}
    {actions && choices}
  </section>;
}
