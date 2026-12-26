import { expect,it } from 'vitest';
import { accepted, channels, failureKey, rolled } from './rpgTable';

it('never falls back to the private lane in the public story or companion log',()=>{
  const rows = [{lane:'kp',content:'hidden'}, {lane:'character',content:'hello'}, {lane:'shared',content:'result'},
    {lane:'unknown',content:'unknown'}, {content:'unscoped'}];
  expect(channels(rows,'character')).toEqual({publicRows:[rows[2]],privateRows:[rows[1]]});
  expect(channels(rows,'kp')).toEqual({publicRows:[rows[2]],privateRows:[rows[0]]});
});

it('retains rejected turns and recognizes corrections without a turn status',()=>{
  expect(accepted({status:'failed'},false)).toBe(false);
  expect(accepted({status:'failed'},true)).toBe(false);
  expect(accepted({status:'partial',error:'RPG_CHARACTER_GENERATION_FAILED'},false)).toBe(true);
  expect(accepted({operation:'clarify',scene_revision:9},true)).toBe(true);
  expect(failureKey('RPG_KNOWLEDGE_CONFLICT')).toBe('rejected');
  expect(rolled({dice_roll_ids:[]})).toBe(false);
  expect(rolled({dice_roll_ids:['receipt']})).toBe(true);
});
