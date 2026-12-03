import { effectiveParts, turnFromChannelMessage } from '../../shared/room/turnIngest';
import type { ChatArtifactPayload, StickerPayload } from '../../shared/api/types';

export interface PetDialogue {
  id: string;
  msgId?: string;
  text: string;
  sticker?: StickerPayload;
  artifacts?: ChatArtifactPayload[];
  autoPlayTts?: boolean;
}

export function petDialogueDuration(message: PetDialogue): number {
  return Math.max(6000, message.text.length * 80, message.sticker ? 8000 : 0);
}

/** Use the call window's newline segmentation and display normalization. */
export function splitPetDialogue(message: PetDialogue): PetDialogue[] {
  const { parts } = effectiveParts(turnFromChannelMessage(message.id, message.text, 0));
  if (!parts.length && (message.sticker || message.artifacts?.length)) parts.push('');
  return parts.map((text, index) => ({
    ...message, id: `${message.id}:${index}`, msgId: message.msgId ?? message.id, text,
    sticker: index === 0 ? message.sticker : undefined,
    artifacts: index === 0 ? message.artifacts : undefined,
  }));
}
