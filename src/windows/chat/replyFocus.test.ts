import { describe, expect, it } from 'vitest';
import { replyFromBubble, replyPayload } from './replyFocus';
import { historyReplyTo } from './chatHistory';
import type { ChatMsg } from './chatPanelUtils';

describe('bubble reply focus', () => {
  it('keeps the second repeated bubble and the whole-turn anchor', () => {
    const messages: ChatMsg[] = ['same', 'middle', 'same'].map((text, index) => ({
      id: String(index), role: 'assistant', text, time: 1000 + index, turnId: 'turn',
    }));
    const quote = replyFromBubble(messages[2], messages);
    expect(replyPayload(quote)).toEqual({ text: 'same', ts: 1, message_id: 'turn:assistant',
      focus_text: 'same', segment_index: 2 });
  });

  it('quotes visible styled text without its display tags', () => {
    const message: ChatMsg = { id: 'styled', role: 'assistant', text: '<hl>focus</hl>', time: 1000 };
    expect(replyFromBubble(message, [message]).focusText).toBe('focus');
  });

  it('retains focus after history reload and keeps old sidecars compatible', () => {
    expect(historyReplyTo({ time: '12:00', user: 'body', assistant: '', reply_to: {
      text: 'whole preview', ts: 1, message_id: 'turn:assistant', verification_status: 'verified',
      focus_text: 'second bubble', segment_index: 1,
    } })).toEqual({ text: 'second bubble', time: 1000, messageId: 'turn:assistant',
      focusText: 'second bubble', segmentIndex: 1 });
    expect(replyPayload({ text: 'old quote', time: 1000 })).toEqual({ text: 'old quote', ts: 1 });
  });
});
