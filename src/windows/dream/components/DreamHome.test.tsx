import { it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DreamHome } from './DreamHome';
import type { DreamState } from '../../../shared/api/dream-types';

vi.mock('../../../shared/i18n', () => ({ useI18n: () => ({ language:'en-US', t:(key:string)=>key }) }));
const links = {worlds:vi.fn(),replay:vi.fn()};
it('offers only available home routes on an empty server',()=>{
  const html = renderToStaticMarkup(<DreamHome links={links} start={vi.fn()} stories={vi.fn()} cast={vi.fn()}/>);
  for (const name of ['New dream','Casting','Replays','World library','Scenarios']) expect(html).toContain(name);
  expect(html).not.toContain('Memories');
  expect(html).not.toContain('Continue');
});
it('shows only current branch progress and hides new entry for active sessions',()=>{
  const session = {dream_id:'private_12345678',dream_mode:'scenario',scenario:{stage_turns:3,current_stage_id:'hall'}} as DreamState;
  const html = renderToStaticMarkup(<DreamHome session={session} name="Alex" links={links} resume={vi.fn()}/>);
  for (const label of ['Alex','Continue','hall','12345678','Turns 3']) expect(html).toContain(label);
  expect(html).not.toContain('private_');
  expect(html).not.toContain('New dream');
});

import { DreamBookCover } from './DreamBookCover';
vi.mock('./DreamCasting', () => ({CastMenu: () => null}));
it('starts with the mode and enter control, without mounting extra worlds or a second navigation bar',()=>{
  const html = renderToStaticMarkup(<DreamBookCover
    onHome={vi.fn()} links={links} prefsOpen={false} onCast={vi.fn()}
    catalog={{rpg:false,stories:[],failed:false,refresh:vi.fn()}}
    name="Alex" group={false} mode="sandbox" script="" error={null}
    onMode={vi.fn()} onScript={vi.fn()} onEnter={vi.fn()}/>);
  expect(html).toContain('dream-cover__enter');
  expect(html).toContain('dream-cover__choices');
  expect(html).toContain('dream-extras');
  for (const route of ['dream-long-home','dream-home','New dream','Casting','Replays','World library']) {
    expect(html).not.toContain(route);
  }
});
