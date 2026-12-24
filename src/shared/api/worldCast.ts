import { invokeGated } from './authGate';

export type CastChoice = { world: string; opening: string; traits: string[] };
export type CastOption = { world: string; label: string; openings: { ref: string; text: string }[];
  traits: { ref: string; text: string }[]; capabilities: string[] };
export type CastPreview = { revision: string; saved: boolean; existing: boolean; resident: number;
  versions: { world: string; added: number; removed: number; changed: number }[] };
export const listCasts = () => invokeGated<{worlds: CastOption[]}>('dream_cast_world');
export const publishCast = (plan: object, confirm = '') =>
  invokeGated<CastPreview>('dream_cast_world', { body: { plan, confirm } });
