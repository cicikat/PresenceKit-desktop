import type { DreamState } from '../../shared/api/dream-types';

export const assetTypes = {
  background: ['image/png', 'image/jpeg', 'image/webp'],
  outfit: ['image/png', 'image/jpeg', 'image/webp'],
  audio: ['audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mpeg'],
};
export type Slot = keyof typeof assetTypes;
export type Assets = Partial<Record<Slot, File>> & { mood?: string };

export function sceneScope(character: string, state: DreamState | null) {
  const session = character && state?.dream_id ? JSON.stringify([character, state.dream_id]) : '';
  const scene = state?.scenario?.current_stage_id || state?.current_stage_id ||
    state?.scene_state || state?.scene_label || '';
  return { session, scene };
}

export async function validAsset(slot: Slot, file: File) {
  if (!assetTypes[slot].includes(file.type) || !file.size ||
    file.size > (slot === 'audio' ? 24 : 8) * 1024 * 1024) return false;
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  switch (file.type) {
    case 'image/png': return header.startsWith('\x89PNG\r\n\x1a\n');
    case 'image/jpeg': return header.startsWith('\xff\xd8\xff');
    case 'image/webp': return header.startsWith('RIFF') && header.slice(8) === 'WEBP';
    case 'audio/wav':
    case 'audio/x-wav': return header.startsWith('RIFF') && header.slice(8) === 'WAVE';
    case 'audio/ogg': return header.startsWith('OggS');
    case 'audio/mpeg': return header.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224);
    default: return false;
  }
}
