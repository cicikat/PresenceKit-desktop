import { invokeGated } from './authGate';

export type PerformanceId = 'self' | 'role' | 'immersive' | 'full' | 'npc';
export type CastPerformance = {
  id: PerformanceId;
  identity: string;
  memory: boolean;
  relationship: 'familiar' | 'stranger';
  capabilities: string[];
  lucid: boolean;
  recall: boolean;
};
export type CastChoice = { world: string; opening: string; traits: string[]; home?: {id:string;revision:number;opening:0|1}; performance?: PerformanceId };
export type CastOption = { world: string; label: string; openings: { ref: string; text: string }[];
  traits: { ref: string; text: string }[]; capabilities: string[]; performances?: CastPerformance[] };
export type CastPreview = { revision: string; saved: boolean; existing: boolean; resident: number;
  versions: { world: string; added: number; removed: number; changed: number }[] };
export const listCasts = () => invokeGated<{worlds: CastOption[]; homes_version?:number; homes?:unknown}>('dream_cast_world');
export type HomeCommand = {action:'create'; idea:string; request_id:string} | {
  action:'plant'|'furnish'|'move'|'visit'|'advance'|'pause'|'resume'|'freeze'|'daily'; id:string; revision:number;
};
export const updateHome = (home: HomeCommand) =>
  invokeGated<{home:unknown}>('dream_cast_world', {body:{home}});
export const publishCast = (plan: object, confirm = '') =>
  invokeGated<CastPreview>('dream_cast_world', { body: { plan, confirm } });
