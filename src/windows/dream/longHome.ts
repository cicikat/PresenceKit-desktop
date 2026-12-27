import type { CastChoice, HomeCommand } from '../../shared/api/worldCast';

export type Residence = {
  id:string; version:1; revision:number; world:string; idea:string; identity:string; day:number; weather:string;
  house:string; furniture:string[]; plant:string; neighbor:number; schedule:string; paused:boolean;
  offline:'daily'|'pause'; openings:[string,string];
};

const key = (s:unknown) => typeof s==='string' && /^[a-z0-9_-]{1,128}$/i.test(s);
const text = (s:unknown) => typeof s==='string' && s.length<=512;
export function validHome(value:unknown): value is Residence {
  const row = value as Residence;
  return !!row && row.version===1 && key(row.id) && key(row.world)
    && Number.isSafeInteger(row.revision) && row.revision>=0 && Number.isSafeInteger(row.neighbor)
    && Number.isSafeInteger(row.day) && row.day>0 && typeof row.paused==='boolean'
    && ['daily','pause'].includes(row.offline)
    && [row.idea,row.identity,row.weather,row.house,row.plant,row.schedule].every(text)
    && Array.isArray(row.furniture) && row.furniture.length<=3 && row.furniture.every(text)
    && Array.isArray(row.openings) && row.openings.length===2 && row.openings.every(text);
}

export function enterHome(home:Residence, opening:0|1):CastChoice {
  return {world:home.world,opening:'',traits:[],home:{id:home.id,revision:home.revision,opening}};
}

export function homeActions(home:Residence):Exclude<HomeCommand['action'],'create'>[] {
  const clock = home.offline==='pause'?'daily':'freeze';
  if (home.paused) return ['resume',clock];
  return [...(home.plant==='空地'?['plant' as const]:[]),'move',
    ...(home.furniture.length<3?['furnish' as const]:[]),'visit','advance','pause',clock];
}
