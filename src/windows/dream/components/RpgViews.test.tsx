import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { RpgViews, type ViewAction } from './RpgViews';

vi.mock('../../../shared/i18n', () => ({ useI18n: () => ({ language: 'en-US' }) }));
const views = { version: 1, place: 'basement', together: false, auto_left: 2, places: ['attic', 'basement'],
  private_facts: [{ id: 'p1', value: 'photo' }], witnessed: ['SHARED_RADIO_SIGNAL'], secret: 'certificate' };
const map = { version: 1, visited: ['basement'], supplies: 1, ground: [], routes: [{ to: 'attic', locked: true }],
  inventory: [{ id: 'coat', label: 'coat', kind: 'gear', equipped: true, tradable: false }],
  offers: [{ id: 'key', label: 'brass key' }], quests: [{ id: 'q', label: 'Escape', done: 1, total: 2 }] };
const show = (patch = {}, active: ViewAction | null = null) => renderToStaticMarkup(
  <RpgViews views={{ ...views, ...patch }} active={active} disabled={false} waiting={false} act={vi.fn()}/>);

it('keeps private facts on the player tab and only permits sharing at the same place', () => {
  const html = show();
  expect(html).toContain('photo');
  expect(html).not.toContain('certificate');
  expect(html).not.toContain('SHARED_RADIO_SIGNAL');
  expect(html).toContain('Go to attic');
  expect(html).not.toContain('Go to basement');
  expect(html).toMatch(/disabled="">Share this clue/);
  expect(show({ together: true })).not.toMatch(/disabled="">Share this clue/);
});

it('shows local routes, progress and inventory without exposing distant offers', () => {
  const html = show({ map });
  expect(html).toMatch(/disabled="">Go to attic · Locked/);
  expect(html).toContain('Escape 1/2');
  expect(html).toContain('Unequip coat');
  expect(html).not.toContain('Give coat');
  expect(html).not.toContain('brass key');
  expect(show({ map, together: true })).toContain('Accept brass key');
  expect(show({ map: { ...map, supplies: 0, routes: [{ to: 'attic', locked: false }] } })).toMatch(/disabled="">Go to attic/);
});

it('retains text travel and private facts if the map cannot be read', () => {
  for (const broken of [{ ...map, version: 2 }, { ...map, inventory: [null] }]) {
    const html = show({ map: broken });
    expect(html).toContain('Map unavailable');
    expect(html).toContain('Go to attic');
    expect(html).toContain('photo');
  }
});

it('limits automatic turns, offers interruption, and rejects unknown projections', () => {
  expect(show({ auto_left: 0 })).toMatch(/disabled="">Let companion act once/);
  expect(show({}, 'auto')).toContain('>Interrupt and wait</button>');
  expect(show({ version: 2 })).not.toContain('photo');
  expect(show({ private_facts: [null] })).toContain('Investigation unavailable');
});
