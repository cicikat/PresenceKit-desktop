import type { ReplyToPayload } from '../../shared/api/types';
import type { ChatMsg } from './chatPanelUtils';
import { normalizeChatDisplayText } from '../../shared/chat/chatDisplay';
import { spokenInlineText } from '../../shared/chat/inlineStyle';

export interface ReplyQuote {
  text: string;
  time: number;
  messageId?: string;
  focusText?: string;
  segmentIndex?: number;
}

export function replyFromBubble(msg: ChatMsg, messages: ChatMsg[]): ReplyQuote {
  const raw = msg.segmentedContent ?? msg.text;
  const text = msg.role === 'assistant' ? spokenInlineText(raw) : normalizeChatDisplayText(raw);
  const siblings = msg.turnId ? messages.filter(item => item.turnId === msg.turnId
    && item.role === msg.role && (item.segmentedContent ?? item.text).trim()) : [msg];
  const index = siblings.findIndex(item => item.id === msg.id);
  return {
    text, time: siblings[0]?.time ?? msg.time,
    ...(msg.turnId && (msg.role === 'user' || msg.role === 'assistant')
      ? { messageId: `${msg.turnId}:${msg.role}` } : {}),
    ...(text.trim() ? { focusText: text.slice(0, 200) } : {}),
    ...(index >= 0 ? { segmentIndex: index } : {}),
  };
}

export function replyPayload(quote: ReplyQuote): ReplyToPayload {
  return {
    text: quote.text.slice(0, 200), ts: quote.time / 1000,
    ...(quote.messageId ? { message_id: quote.messageId } : {}),
    ...(quote.focusText ? { focus_text: quote.focusText.slice(0, 200) } : {}),
    ...(quote.segmentIndex !== undefined ? { segment_index: quote.segmentIndex } : {}),
  };
}
