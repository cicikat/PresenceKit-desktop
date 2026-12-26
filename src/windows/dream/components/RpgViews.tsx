import { RpgMap } from './RpgMap';
import { useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import { rpgViewMessages } from '../../../shared/i18n/rpgViewMessages';

export type ViewAction = 'move' | 'share' | 'auto' | 'stop' | 'pickup' | 'take' | 'give' | 'equip' | 'consume';
type Views = {
  version: 1; place: string; together: boolean; auto_left: number;
  map?: unknown; places: string[]; private_facts: { id: string; value: string }[]; witnessed: string[];
};

function validViews(raw: unknown): raw is Views {
  if (!raw || typeof raw !== 'object') return false;
  const v = raw as Views;
  const strings = (items: unknown) => Array.isArray(items) && items.every(item => typeof item === 'string');
  return v.version === 1 && typeof v.place === 'string' && typeof v.together === 'boolean'
    && [0, 1, 2].includes(v.auto_left) && strings(v.places) && strings(v.witnessed)
    && Array.isArray(v.private_facts) && v.private_facts.every(f => f && typeof f.id === 'string' && typeof f.value === 'string');
}

export function RpgViews({ views, active, disabled, waiting, act }: {
  views: unknown; active: ViewAction | null; disabled: boolean; waiting: boolean;
  act: (action: ViewAction, message: string) => void;
}) {
  const m = rpgViewMessages[useI18n().language];
  const [companion, setCompanion] = useState(false);
  if (!validViews(views)) return <div role="alert">{m.invalid}</div>;
  const locked = disabled || !!active;
  return <div data-rpg-views="" style={{ gridColumn: '1 / -1', padding: 10, maxHeight: '30vh', overflow: 'auto' }}>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <button type="button" aria-pressed={!companion} onClick={() => setCompanion(false)}>{m.self}</button>
      <button type="button" aria-pressed={companion} onClick={() => setCompanion(true)}>{m.companion}</button>
      <button type="button" disabled={locked || !views.auto_left} onClick={() => act('auto', 'auto')}>{m.auto}</button>
      <small>{m.left} {views.auto_left}</small>
      <button type="button" disabled={active !== 'auto' && locked} onClick={() => act('stop', 'stop')}>
        {active === 'auto' ? m.stop : m.wait}
      </button>
      {waiting && <span role="status">{m.waiting}</span>}
    </div>
    {companion ? <div data-witnessed="">
      {views.witnessed.length ? views.witnessed.map((text, index) => <p key={index}>{text}</p>) : m.empty}
    </div> : <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBlock: 8 }}>
        <strong>{views.place} · {views.together ? m.together : m.apart}</strong>
        <RpgMap map={views.map} places={views.places.filter(p => p !== views.place)}
          together={views.together} disabled={locked} act={act}/>
      </div>
      {!views.together && <small>{m.hint}</small>}
      {views.private_facts.map(f => <div key={f.id} style={{ overflowWrap: 'anywhere' }}>
        {f.value} <button type="button" disabled={locked || !views.together} onClick={() => act('share', f.id)}>{m.share}</button>
      </div>)}
    </>}
  </div>;
}
