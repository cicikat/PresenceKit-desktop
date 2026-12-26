import type { DreamMessage } from '../../shared/api/dream-types';

export type Bookmark = { session: string; message: string; part: number };
export type Passage = Bookmark & { role: DreamMessage['role'] | 'narrator'; text: string; speaker?: string };

// The HTTP final answer can replace an optimistic stream with a new segmentation.
// Project from the latest version of each message, preserving its insertion order.
export function passages(session: string, messages: DreamMessage[]): Passage[] {
  const byId = new Map(messages.map(m => [m.wsMsgId || m.id, m]));
  const result: Passage[] = [];
  for (const [message, m] of byId) {
    const segments = m.segments?.length ? m.segments : [{ type: 'say', text: m.segmentedContent || m.text }];
    segments.forEach((segment, part) => {
      if (segment.text.trim() || (part === 0 && m.originalText)) result.push({
        session, message, part, speaker: m.speakerId, text: segment.text,
        role: m.role === 'her' && segment.type !== 'say' ? 'narrator' : m.role,
      });
    });
  }
  return result;
}

export function locate(pages: Passage[], cursor: Bookmark | null): number {
  const latest = pages.length - 1;
  if (latest < 0) return -1;
  if (!cursor || cursor.session !== pages[latest].session) {
    return pages.findIndex(p => p.message === pages[latest].message);
  }
  let best = -1;
  for (let i = 0; i <= latest; i++) {
    if (pages[i].message !== cursor.message) continue;
    best = i;
    if (pages[i].part >= cursor.part) break;
  }
  // The chat cap can prune the current page during a long look back.
  return Math.max(0, best);
}

export function sendKey(event: {key: string; isComposing: boolean; keyCode: number; repeat: boolean; shiftKey: boolean}) {
  return event.key === 'Enter' && !event.isComposing && !event.repeat && !event.shiftKey && event.keyCode !== 229;
}
