import type { DiaryListItem } from '../../shared/api/types';
import { stripMarkdownSyntax } from '../../shared/chat/chatDisplay';

/** One short excerpt, never the full diary or an emotion-state label. */
export function diaryNote(entries: readonly DiaryListItem[]): string | null {
  for (const entry of entries) {
    const text = stripMarkdownSyntax(entry.feeling || '');
    if (!text) continue;
    const sentence = text.match(/^.*?[。！？.!?](?:[”」])/u)?.[0] ?? text.match(/^.*?[。！？.!?]/u)?.[0] ?? text;
    return sentence.length > 90 ? sentence.slice(0, 89) + '…' : sentence;
  }
  return null;
}
