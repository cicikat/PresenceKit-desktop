import { expect, it } from 'vitest';
import { enterHome, homeActions, validHome, type Residence } from './longHome';

const sample: Residence = {
  version:1,id:'first',world:'cast_shared',revision:3,idea:'海边',identity:'渔民',day:1,weather:'晴',
  house:'灯塔',furniture:[],plant:'空地',neighbor:0,schedule:'散步',paused:false,
  offline:'pause',openings:['起风','潮汐'],
};

it('binds a selected instance and opening without copying live data into the cast',()=>{
  expect(validHome(sample)).toBe(true);
  expect(enterHome(sample,1)).toEqual({world:'cast_shared',opening:'',traits:[],home:{id:'first',revision:3,opening:1}});
  expect(enterHome({...sample,id:'other'},0).home?.id).toBe('other');
  for(const invalid of [{version:2},{revision:-1},{id:'../x'},{furniture:'chair'},{openings:['one']},{offline:'unknown'}])
    expect(validHome({...sample,...invalid})).toBe(false);
});

it('restricts paused worlds to resuming and changing offline policy',()=>{
  expect(homeActions({...sample,paused:true})).toEqual(['resume','daily']);
  expect(homeActions({...sample,paused:true,offline:'daily'})).toEqual(['resume','freeze']);
  const complete=homeActions({...sample,plant:'发芽',furniture:['A','B','C']});
  expect(complete).not.toContain('plant');
  expect(complete).not.toContain('furnish');
  expect(complete).toContain('advance');
});
