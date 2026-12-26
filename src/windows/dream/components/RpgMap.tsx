import { useI18n } from '../../../shared/i18n';
import { rpgViewMessages } from '../../../shared/i18n/rpgViewMessages';
import type { ViewAction } from './RpgViews';

type Item = { id: string; label: string };
type TravelMap = {
  version: 1; supplies: number; visited: string[];
  routes: { to: string; locked: boolean }[];
  ground: Item[]; offers: Item[];
  inventory: (Item & { kind: 'gear' | 'food' | 'key'; equipped: boolean; tradable: boolean })[];
  quests: (Item & { done: number; total: number })[];
};

function validMap(raw: unknown): raw is TravelMap {
  if (!raw || typeof raw !== 'object') return false;
  const map = raw as TravelMap;
  const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const item = (i: Item) => i && typeof i.id === 'string' && typeof i.label === 'string';
  return map.version === 1 && count(map.supplies)
    && Array.isArray(map.visited) && map.visited.every(p => typeof p === 'string')
    && Array.isArray(map.routes) && map.routes.every(r => r && typeof r.to === 'string' && typeof r.locked === 'boolean')
    && Array.isArray(map.ground) && map.ground.every(item) && Array.isArray(map.offers) && map.offers.every(item)
    && Array.isArray(map.inventory) && map.inventory.every(i => item(i) && ['key', 'gear', 'food'].includes(i.kind)
      && typeof i.equipped === 'boolean' && typeof i.tradable === 'boolean')
    && Array.isArray(map.quests) && map.quests.every(q => item(q) && count(q.done) && count(q.total) && q.done <= q.total);
}

export function RpgMap({ map, places, together, disabled, act }: {
  map?: unknown; places: string[]; together: boolean; disabled: boolean;
  act: (action: ViewAction, message: string) => void;
}) {
  const m = rpgViewMessages[useI18n().language];
  if (!validMap(map)) return <>
    {map !== undefined && <small role="status">{m.mapUnavailable}</small>}
    {places.map(p => <button type="button" key={p} disabled={disabled} onClick={() => act('move', p)}>{m.move} {p}</button>)}
  </>;
  const command = (i: Item, action: ViewAction, label = m[action]) =>
    <button type="button" aria-label={label + ' ' + i.label} disabled={disabled} onClick={() => act(action, i.id)}>{label}</button>;
  return <div data-rpg-map="" style={{ flexBasis: '100%', overflowWrap: 'anywhere' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <strong>{m.supplies} {map.supplies}</strong>
      {map.supplies === 0 && <small>{m.noSupplies}</small>}
      {map.routes.filter(r => places.includes(r.to)).map(r =>
        <button type="button" key={r.to} disabled={disabled || r.locked || !map.supplies} onClick={() => act('move', r.to)}>
          {m.move} {r.to}{r.locked && ' · ' + m.locked}
        </button>)}
    </div>
    <details>
      <summary>{m.map} · {m.inventory} ({map.inventory.length}) · {m.quests} ({map.quests.length})</summary>
      <div>{m.visited} · {map.visited.join(' → ')}</div>
      {map.ground.map(i => <div key={i.id}>{m.ground} · {i.label} {command(i, 'pickup')}</div>)}
      {together && map.offers.map(i => <div key={i.id}>{m.offers} · {i.label} {command(i, 'take')}</div>)}
      {map.inventory.map(i => <div key={i.id}>
        {m.inventory} · {i.label} {i.kind === 'gear' && command(i, 'equip', i.equipped ? m.unequip : m.equip)}
        {i.kind === 'food' && command(i, 'consume')}
        {together && i.tradable && command(i, 'give')}
      </div>)}
      {map.quests.map(q => <div key={q.id}>{m.quests} · {q.label} {q.done}/{q.total}</div>)}
    </details>
  </div>;
}
