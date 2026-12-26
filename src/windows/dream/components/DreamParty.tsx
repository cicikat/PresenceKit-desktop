import { useState } from 'react';
import type { RpgParty, RpgCard, RpgRules } from '../../../shared/api/dream-types';
import { useI18n } from '../../../shared/i18n';
import { partyMessages } from '../../../shared/i18n/partyMessages';
import './dreamParty.css';

const actors = ['player', 'character'] as const;
const stats = ['body', 'mind', 'agility', 'observe', 'persuade', 'fight'] as const;
type Messages = Record<string, string>;

export function startingParty(points: number, m: Messages): RpgParty {
  // Allocate the six base points first. Both actors have different specialities at every budget.
  const more = (n: number) => points >= 6 + n ? 1 : 0;
  return { version: 1,
    player: { job: m.scout, trait: m.careful, background: '',
      attributes: { body: 1 + more(4), mind: 1 + more(1), agility: 1 + more(3) },
      skills: { observe: 2 + more(2), persuade: 1 + more(5), fight: more(6) } },
    character: { job: m.guide, trait: m.calm, background: '',
      attributes: { body: 1 + more(1), mind: 1 + more(5), agility: 1 + more(2) },
      skills: { observe: more(6), persuade: 1 + more(4), fight: 2 + more(3) } },
  };
}

const total = (card: RpgCard) => stats.reduce((sum, key) => sum + { ...card.attributes, ...card.skills }[key], 0);

export function partyReady(party: RpgParty, points: number) {
  return Number.isInteger(points) && points >= 6 && points <= 12 && actors.every(actor => {
    const card = party[actor];
    const values = { ...card.attributes, ...card.skills };
    return [card.job, card.trait].every(s => s.trim() && Array.from(s).length <= 40)
      && Array.from(card.background ?? '').length <= 500 && total(card) === points
      && stats.every(k => Number.isInteger(values[k]) && values[k] >= 0 && values[k] <= 5);
  });
}

const packs = {
  light: { direction: 'high', damage: 1 },
  d100: { direction: 'low', damage: 2 },
  d20: { direction: 'high', damage: 2 },
  survival: { direction: 'low', damage: 3 },
} as const;

export function RuleNote({ rules }: { rules?: RpgRules }) {
  const m = partyMessages[useI18n().language];
  if (!rules) return null;
  if (rules === 'unsupported') return <div role="alert">{m.unsupported}</div>;
  const { direction, damage } = rules.id === 'custom' ? rules : packs[rules.id];
  return <div data-party-rules={rules.id}>
    <strong>{m[rules.id]}</strong> · {direction && damage
      ? m[direction] + ' · ' + m.damage.replace('{amount}', String(damage)) : m.module}
    <div><small>{m.order}</small></div>
  </div>;
}

export function PartyWizard({ points, name, onEnter, rules }: {
  rules?: RpgRules;
  points: number; name: string; onEnter: (party: RpgParty) => void;
}) {
  const { language, t } = useI18n();
  const m = partyMessages[language];
  const [party, setParty] = useState(() => startingParty(points, m));
  const [confirmed, confirm] = useState(false);
  const valid = rules !== 'unsupported' && partyReady(party, points);
  return <section className="dream-party">
    <RuleNote rules={rules}/>
    <div className="dream-party__pair">{actors.map(actor => {
      const card = party[actor];
      const values = { ...card.attributes, ...card.skills };
      const update = (change: Partial<RpgCard>) => {
        confirm(false);
        setParty(prev => ({ ...prev, [actor]: { ...prev[actor], ...change } }));
      };
      return <fieldset key={actor} data-party-card={actor}>
        <legend>{actor === 'player' ? m.player : name || m.character}</legend>
        <div className="dream-party__fields">
          {(['job', 'trait'] as const).map(key => <label key={key}>{m[key]}
            <input name={key} maxLength={40} required value={card[key]} onChange={e => update({ [key]: e.target.value })}/>
          </label>)}
        </div>
        <div className="dream-party__stats">{stats.map(key =>
          <label key={key}>{m[key]}
            <select name={key} value={values[key]} onChange={e => {
              const group = key in card.attributes ? 'attributes' : 'skills';
              update({ [group]: { ...card[group], [key]: Number(e.target.value) } });
            }}>{[0,1,2,3,4,5].map(n => <option key={n} value={n}>{n}</option>)}</select>
          </label>)}
        </div>
        <div className="dream-party__line">
          <output aria-invalid={total(card) !== points}>{m.budget} {total(card)} / {points}</output>
          <span>HP {10 + values.body} · SAN {10 + values.mind}</span>
        </div>
        <label>{m.background}
          <textarea rows={2} name="background" maxLength={500} value={card.background ?? ''}
            onChange={e => update({ background: e.target.value })}/>
        </label>
      </fieldset>;
    })}</div>
    <small>{m.private}</small>
    {!valid && <div role="alert">{m.invalid}</div>}
    <label><input type="checkbox" data-party-confirm="" disabled={!valid} checked={confirmed}
      onChange={e => confirm(e.target.checked)}/> {m.confirm}</label>
    <button type="button" className="dream-cover__enter" disabled={!valid || !confirmed}
      onClick={() => valid && confirmed && onEnter(party)}>{t('v5.dream.ui.enter')}</button>
  </section>;
}

export function PartyRoster({ party, name, rules }: { party?: RpgParty; name: string; rules?: RpgRules }) {
  const m = partyMessages[useI18n().language];
  if (!party || party.version !== 1) return <div className="dream-roster"><RuleNote rules={rules}/>{m.missing}</div>;
  return <details data-party-roster="" className="dream-roster">
    <summary>{m.roster}</summary>
    <RuleNote rules={rules}/>
    <div className="dream-party__pair">{actors.map(actor => {
      const card = party[actor];
      const values = { ...card.attributes, ...card.skills };
      return <article key={actor}>
        <strong>{actor === 'player' ? m.player : name || m.character} · {card.job}</strong>
        <div>{card.trait}</div>
        <div>HP {card.hp ?? '—'} · SAN {card.sanity ?? '—'} · {card.statuses?.join(' · ') || m.healthy}</div>
        <div className="dream-party__stats">{stats.map(key => <span key={key}>{m[key]} {values[key]}</span>)}</div>
      </article>;
    })}</div>
  </details>;
}
