import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { RpgViews, type ViewAction } from './RpgViews';

vi.mock('../../../shared/i18n', () => ({ useI18n: () => ({ language: 'en-US' }) }));
const views = { version: 1, place: 'basement', together: false, auto_left: 2, places: ['attic', 'basement'],
  private_facts: [{ id: 'p1', value: 'photo' }], witnessed: ['SHARED_RADIO_SIGNAL'], secret: 'certificate' };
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

it('limits automatic turns, offers interruption, and rejects unknown projections', () => {
  expect(show({ auto_left: 0 })).toMatch(/disabled="">Let companion act once/);
  expect(show({}, 'auto')).toContain('>Interrupt and wait</button>');
  expect(show({ version: 2 })).not.toContain('photo');
  expect(show({ private_facts: [null] })).toContain('Investigation unavailable');
});
