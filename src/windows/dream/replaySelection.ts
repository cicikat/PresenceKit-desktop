import type { DreamArchiveMessage, DreamMessage } from '../../shared/api/dream-types';
import { dreamReply } from './dreamReply';
import { mapCanonicalDreamMessage } from '../../shared/dream/dreamMessage';

export function isCurrentReplayRequest(
  requestId: number,
  currentRequestId: number,
  selectedDreamId: string | null,
  responseDreamId: string,
): boolean {
  return requestId === currentRequestId
    && selectedDreamId !== null
    && selectedDreamId === responseDreamId;
}

export function mapArchiveMessages(
  dreamId: string,
  messages: DreamArchiveMessage[],
  offset = 0,
): DreamMessage[] {
  return messages.map((message, index) => {
    const id = `replay:${dreamId}:${offset + index}`;
    if (message.role === 'user') return mapCanonicalDreamMessage({ id, role: 'user', text: message.content });
    return dreamReply(id, {
      reply: message.display_content ?? message.content,
      original_reply: message.content,
      segments: message.segments,
      segmented_content: message.segmented_content,
    });
  });
}
