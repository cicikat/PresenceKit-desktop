import { invokeGated } from './authGate';

export type ImprovPreview = { id: string; version: 1; title: string; summary: string };
type Settings = {
  op: 'generate'; theme: string; difficulty: 'easy' | 'normal' | 'hard'; minutes: 30 | 60 | 90; exclude: string[];
};
type Request = Settings | { op: 'list' } | { op: 'cancel' | 'confirm'; id: string };

export const validImprovId = (id: unknown): id is string => typeof id === 'string' && /^improv_[a-f0-9]{32}$/.test(id);

export function readPreview(raw: unknown): ImprovPreview {
  const item = raw as Partial<ImprovPreview> | null;
  if (!item || item.version !== 1 || !validImprovId(item.id) || typeof item.title !== 'string'
    || !item.title.trim() || typeof item.summary !== 'string' || !item.summary.trim()) throw Error('invalid preview');
  return { version: 1, id: item.id, title: item.title, summary: item.summary };
}

export function improvSettings(theme: string, difficulty: string, minutes: number, excluded: string): Settings | null {
  const exclude = excluded.split(/[，,、\n]/).map(s => s.trim()).filter(Boolean);
  if (!theme.trim() || [...theme.trim()].length > 200 || exclude.length > 20 || exclude.some(s => [...s].length > 40)
    || (difficulty !== 'easy' && difficulty !== 'normal' && difficulty !== 'hard')
    || (minutes !== 30 && minutes !== 60 && minutes !== 90)) return null;
  return { op: 'generate', theme: theme.trim(), difficulty, minutes, exclude };
}

export async function improvRequest(improv: Request): Promise<ImprovPreview[]> {
  const result = await invokeGated<{ok?: boolean; modules?: unknown; preview?: unknown}>('dream_scene_action',
    { fork: true, body: { dream_mode: 'rpg', improv } });
  if (result?.ok !== true) throw Error('improv unavailable');
  if (improv.op === 'list') {
    if (!Array.isArray(result.modules)) throw Error('invalid list');
    return result.modules.map(readPreview);
  }
  if (improv.op === 'cancel') return [];
  const preview = readPreview(result.preview);
  if (improv.op === 'confirm' && preview.id !== improv.id) throw Error('preview mismatch');
  return [preview];
}
