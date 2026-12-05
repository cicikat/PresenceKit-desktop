// Pure group-chat helpers extracted from GroupChatPanel.tsx.
// No React / no Tauri imports: the panel owns rendering and effects, this
// module owns the testable stream-accumulation and speaker-label rules.
// Reply splitting itself lives in replyParagraphs.ts and is shared with
// the 1:1 chat (chatPanelUtils.splitReply delegates to it as well).
import { splitReplyParagraphs } from './replyParagraphs';

export interface StreamParts {
  /** Full accumulated stream text after applying the delta. */
  text: string;
  /** Display parts for the accumulated text; never empty ([''] while blank). */
  parts: string[];
}

/**
 * Apply one stream delta to the accumulated text and compute the live
 * bubble parts. Mirrors the semantics GroupChatPanel used inline:
 * accumulate raw text, split with the shared paragraph rule, and keep a
 * single empty part while nothing has arrived yet.
 */
export function nextStreamParts(accumulated: string, delta: string): StreamParts {
  const text = accumulated + delta;
  const parts = splitReplyParagraphs(text);
  return { text, parts: parts.length === 0 ? [''] : parts };
}

export interface SpeakerLabelMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  speakerId?: string;
}

const SPEAKER_RUN_SENTINEL = '__sentinel__';

/**
 * Ids of assistant bubbles that should show a speaker label: the first
 * bubble of each consecutive run by the same speaker. A user message ends
 * the current run; system messages neither get a label nor break a run.
 */
export function speakerLabelIds(messages: readonly SpeakerLabelMessage[]): Set<string> {
  const labelled = new Set<string>();
  let prevSpeakerId: string | undefined = SPEAKER_RUN_SENTINEL;
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'user') { prevSpeakerId = SPEAKER_RUN_SENTINEL; continue; }
    if (m.speakerId !== prevSpeakerId) {
      labelled.add(m.id);
      prevSpeakerId = m.speakerId;
    }
  }
  return labelled;
}
