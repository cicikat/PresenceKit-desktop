import { expect, it } from 'vitest';
import { sceneScope, validAsset } from './sceneAssets';
import type { DreamState } from '../../shared/api/dream-types';

it('keeps local media specific to the actor, dream and authored stage',()=>{
  const state = {dream_id:'night',scene_label:'Lake',scenario:{current_stage_id:'hall'}} as DreamState;
  const first=sceneScope('A',state);
  expect(first.scene).toBe('hall');
  expect(sceneScope('B',state).session).not.toBe(first.session);
  expect(sceneScope('A',{...state,dream_id:'morning'}).session).not.toBe(first.session);
  expect(sceneScope('',state).session).toBe('');
  expect(sceneScope('A',null).session).toBe('');
  expect(sceneScope('A',{...state,scenario:undefined}).scene).toBe('Lake');
});

it('limits local files before reading and rejects disguised markup and mismatched headers',async()=>{
  const wav = new File(['RIFF1234WAVE'],'rain.wav',{type:'audio/wav'});
  expect(await validAsset('audio',wav)).toBe(true);
  expect(await validAsset('outfit',wav)).toBe(false);
  expect(await validAsset('background',new File(['<svg/>'],'x.png',{type:'image/png'}))).toBe(false);
  expect(await validAsset('audio',new File([],'empty.mp3',{type:'audio/mpeg'}))).toBe(false);
  expect(await validAsset('audio',{type:'audio/wav',size:24*1024*1024+1} as File)).toBe(false);
  expect(await validAsset('outfit',{type:'image/png',size:8*1024*1024+1} as File)).toBe(false);
});
