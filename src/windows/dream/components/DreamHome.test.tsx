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
