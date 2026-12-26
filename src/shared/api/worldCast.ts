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
export type CastChoice = { world: string; opening: string; traits: string[]; performance?: PerformanceId };
export type CastOption = { world: string; label: string; openings: { ref: string; text: string }[];
  traits: { ref: string; text: string }[]; capabilities: string[]; performances?: CastPerformance[] };
export type CastPreview = { revision: string; saved: boolean; existing: boolean; resident: number;
  versions: { world: string; added: number; removed: number; changed: number }[] };
export const listCasts = () => invokeGated<{worlds: CastOption[]}>('dream_cast_world');
export const publishCast = (plan: object, confirm = '') =>
  invokeGated<CastPreview>('dream_cast_world', { body: { plan, confirm } });
