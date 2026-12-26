import type { DreamChatResponse, DreamMessage } from '../../shared/api/dream-types';
import { mapCanonicalDreamMessage } from '../../shared/dream/dreamMessage';

export function dreamReply(id: string, response: Pick<DreamChatResponse,
  'reply' | 'original_reply' | 'segments' | 'segmented_content' | 'transform_warnings'>): DreamMessage {
  const message = mapCanonicalDreamMessage({
    id, role: 'her', text: response.reply,
    segments: response.segments, segmentedContent: response.segmented_content,
  });
  if (typeof response.original_reply === 'string' && response.original_reply !== response.reply) {
    message.originalText = response.original_reply;
  }
  if (Array.isArray(response.transform_warnings)) {
    message.transformWarnings = response.transform_warnings.slice(0, 16).filter(w =>
      w && Number.isInteger(w.index) && w.index >= 0 &&
      ['length', 'matches', 'invalid', 'rules'].includes(w.reason) &&
      ['input', 'context', 'display'].includes(w.stage));
  }
  return message;
}
