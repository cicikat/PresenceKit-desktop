import type { ReplyQuote } from './replyFocus';
import type { ChatArtifactPayload, ChatLogEntry } from '../../shared/api/types';
import { normalizeChatArtifacts } from '../../shared/api/chatArtifacts';
import { splitReplyParagraphs } from './replyParagraphs';

export interface HistoryImage { sha256: string; filename: string }

export function historyUserPart(entry: ChatLogEntry) {
  const images: HistoryImage[] = [];
  let text = historyVisibleText(entry.user || '');
  const refs = Array.isArray(entry.media_refs) ? entry.media_refs.slice(0, 10) : [];
  for (const ref of refs) {
    if (!ref || typeof ref.filename !== 'string' || !ref.filename || /[\\/\r\n]/.test(ref.filename)) continue;
    const filename = ref.filename.slice(0, 180);
    if (ref.kind === 'file' && !text.startsWith('📎 ')) {
      text = '📎 ' + filename + (text ? '\n' + text : '');
    } else if (ref.kind === 'image' && ref.availability === 'available' &&
        typeof ref.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(ref.sha256)) {
      images.push({ sha256: ref.sha256.toLowerCase(), filename });
    }
  }
  return text || images.length ? { text, images } : undefined;
}

// Both initial history and pagination must restore sidecars, including file-only turns.
export function historyAssistantParts(entry: ChatLogEntry): { text: string; artifacts?: ChatArtifactPayload[] }[] {
  const artifacts = normalizeChatArtifacts(entry.artifacts);
  const parts = splitReplyParagraphs(historyVisibleText(entry.assistant_display_text || entry.assistant || ''));
  if (!parts.length && artifacts?.length) parts.push('');
  return parts.map((text, index) => ({ text, artifacts: index === 0 ? artifacts : undefined }));
}

// Map the structured reply_to sidecar of a history entry to the local quote
// shape used by the sent-quote UI ({ text, time(ms), messageId? }). The entry
// body (`user`) is already clean text; quotes are never parsed out of it.
// Entries without a sidecar (older history) yield undefined.
export function historyReplyTo(entry: ChatLogEntry): ReplyQuote | undefined {
  const replyTo = entry.reply_to;
  if (!replyTo || typeof replyTo.text !== 'string' || !replyTo.text) return undefined;
  const time = typeof replyTo.ts === 'number' && Number.isFinite(replyTo.ts) ? replyTo.ts * 1000 : 0;
  return { text: replyTo.focus_text || replyTo.text, time, ...(replyTo.message_id ? { messageId: replyTo.message_id } : {}), ...(replyTo.focus_text ? { focusText: replyTo.focus_text } : {}), ...(replyTo.segment_index !== undefined ? { segmentIndex: replyTo.segment_index } : {}) };
}

// Legacy servers may include a writer footer on an unanswered history row.
export function historyVisibleText(text: string): string {
  return text.trimEnd().replace(/(?:^|\r?\n)[ \t]*\\?>[ \t]*speaker:(?:user|assistant)(?:[ \t]+(?:turn_id|emotion|intensity|trigger|source|modality|asr_low):\S+)*[ \t]*$/, '').trimEnd();
}
