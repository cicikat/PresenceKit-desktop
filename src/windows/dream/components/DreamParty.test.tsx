import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { partyMessages } from '../../../shared/i18n/partyMessages';
import { partyReady, startingParty, PartyRoster, PartyWizard } from './DreamParty';

vi.mock('../../../shared/i18n', () => ({ useI18n: () => ({ language: 'en-US', t: (key: string) => key }) }));
const m = partyMessages['en-US'];

it('provides two independent legal cards for each module budget and rejects invalid assignments', () => {
  for (let n = 6; n <= 12; n++) {
    const party = startingParty(n, m);
    expect(partyReady(party, n)).toBe(true);
    expect(party.player.skills.observe).not.toBe(party.character.skills.observe);
    party.player.skills.observe += 1;
    expect(partyReady(party, n)).toBe(false);
  }
  const invalid = startingParty(9, m);
  invalid.character.job = ' ';
  expect(partyReady(invalid, 9)).toBe(false);
});

it('requires confirmation and keeps private backgrounds out of both visible sheets', () => {
  const form = renderToStaticMarkup(<PartyWizard points={9} name="Guide" onEnter={() => {}}/>);
  expect(form).toContain('data-party-card="player"');
  expect(form).toContain('data-party-card="character"');
  expect(form).toMatch(/class="dream-cover__enter"[^>]*disabled/);
  const party = startingParty(9, m);
  Object.assign(party.player, { hp: 5, sanity: 11, statuses: ['wounded'], background: 'privatePlayer' });
  party.character.background = 'privateCharacter';
  const visible = renderToStaticMarkup(<PartyRoster party={party} name="Guide"/>);
  expect(visible).toContain('HP 5 · SAN 11');
  expect(visible).toContain('wounded');
  expect(visible).not.toContain('private');
  expect(renderToStaticMarkup(<PartyRoster name="Guide"/>)).toContain(m.missing);
});
