import {it,expect} from 'vitest';
import {mergeTail,snapshot,type Handoff} from './handoff';
import type {DreamState} from '../../shared/api/dream-types';

const pair:Handoff['messages'] = [{role:'user',content:'A'},{role:'assistant',content:'B'}];
const handoff:Handoff = {version:1,revision:0,messages:pair};
const state = {status:'DREAM_ACTIVE',dream_id:'d',dream_mode:'sandbox',handoff} as DreamState;

it('only reads supported active solo sessions and bounded complete pairs',()=>{
  expect(snapshot(state)).toEqual(handoff);
  for(const changes of [{dream_mode:'rpg'},{dream_mode:'other'},{dream_id:''},{status:'DREAM_CLOSING'}])
    expect(snapshot({...state,...changes} as DreamState)).toBeUndefined();
  for(const changes of [{revision:-1},{version:2},{messages:[pair[0]]},{messages:[...pair].reverse()},
    {messages:[pair[0],{role:'assistant',content:'x'.repeat(6000)}]},{messages:Array(7).fill(pair).flat()}])
    expect(snapshot({...state,handoff:{...handoff,...changes}})).toBeUndefined();
});

it('keeps local IDs and segments, appends mobile turns once, and handles a sliding tail',()=>{
  const local=mergeTail([],handoff);
  local[1].originalText='raw';
  const next=mergeTail(local,{...handoff,revision:1,messages:[...pair,...pair]});
  expect(next).toHaveLength(4);
  expect(next[1]).toBe(local[1]);
  const sliding:Handoff={...handoff,revision:2,messages:[...pair,{role:'user',content:'C'},{role:'assistant',content:'D'}]};
  const current=mergeTail(next,sliding);
  expect(current.map(m=>m.text).join('')).toEqual('ABABCD');
  expect(mergeTail(current,sliding)).toBe(current);
});

it('renders restored assistant markup and leaves user text literal',()=>{
  const [user,her]=mergeTail([],{...handoff,messages:[
    {role:'user',content:'<say>literal</say>'},
    {role:'assistant',content:'<do>turns</do><say>hello</say>'},
  ]});
  expect(user.segments).toBeUndefined();
  expect(her.segments?.map(s=>[s.type,s.text])).toEqual([['do','turns'],['say','hello']]);
});


it('keeps an unpaired role opening across refresh and the first player turn',()=>{
  const first = {opening:true,role:'assistant' as const,content:'Hello',msg_id:'opening'};
  const initial = { ...handoff, messages:[first] };
  expect(snapshot({...state,handoff:initial})).toEqual(initial);
  const local = mergeTail([],initial);
  const late = mergeTail(mergeTail([],handoff),{...handoff,revision:1,messages:[first,...pair]});
  expect(late.map(m=>m.text)).toEqual(['Hello','A','B']);
  expect(mergeTail(local,{...handoff,revision:1,messages:[first,...pair]}).map(m=>m.text))
    .toEqual(['Hello','A','B']);
  expect(snapshot({...state,handoff:{...handoff,messages:[{...first,opening:false}]}})).toBeUndefined();
});
