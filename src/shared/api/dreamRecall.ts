import { invokeGated } from './authGate';
import type { DreamArchiveMetadata } from './dream-types';

type Archive = Pick<DreamArchiveMetadata, 'char_id' | 'dream_id'>;
export type RecallPreview = {
  char_id: string;
  status: 'pending' | 'available' | 'isolated' | 'damaged';
  reviewable: boolean;
  preview?: string;
  visible_turns?: number;
};

export async function previewRecall(item: Archive): Promise<RecallPreview> {
  const result = await invokeGated<RecallPreview>('dream_recall_access', {
    charId: item.char_id, dreamId: item.dream_id,
  });
  if (result?.char_id !== item.char_id || !['pending', 'available', 'isolated', 'damaged'].includes(result.status)
      || (result.reviewable && !result.preview)) throw new Error('invalid_recall_preview');
  return result;
}

export async function decideRecall(item: Archive, access: RecallPreview) {
  if (item.char_id !== access.char_id || !access.reviewable || !access.preview
      || !['pending', 'available'].includes(access.status)) throw new Error('stale_recall_preview');
  return invokeGated('dream_recall_access', {
    charId: item.char_id, dreamId: item.dream_id, preview: access.preview, enabled: access.status === 'pending',
  });
}
