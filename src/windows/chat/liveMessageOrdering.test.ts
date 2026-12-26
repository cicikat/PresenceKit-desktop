import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatReplyFallbacks } from './chatReplyFallbacks';
import { insertLiveMessage, SegmentRenderQueue, type OrderableMessage } from './liveMessageOrdering';

interface Msg extends OrderableMessage {
  text: string;
}

const msgTexts = (list: readonly Msg[]) => list.map(m => m.text);

afterEach(() => {
  vi.useRealTimers();
});

describe('insertLiveMessage', () => {
  it('places a background stream after the intervening turn', () => {
    const rows = insertLiveMessage<Msg>([
      { id: 'first', role: 'user', turnId: 'query_a', text: 'one' },
      { id: 'second', role: 'user', turnId: 't2', text: 'two' },
    ], { id: 'reply', role: 'assistant', requestId: 'first', text: 'answer' });
    expect(msgTexts(rows)).toEqual(['one', 'two', 'answer']);
  });
  it('places a turn-only late reply before a newer question', () => {
    const rows = insertLiveMessage<Msg>([
      { id: 'first', role: 'user', turnId: 't1', text: 'one' },
      { id: 'second', role: 'user', turnId: 't2', text: 'two' },
    ], { id: 'reply', role: 'assistant', turnId: 't1', text: 'answer' });
    expect(msgTexts(rows)).toEqual(['one', 'answer', 'two']);
  });
  it('keeps multi-segment assistant parts contiguous when another turn arrives mid-drip', () => {
    let list: Msg[] = [
      { id: 'req-1', role: 'user', requestId: 'req-1', text: 'U1' },
    ];
    list = insertLiveMessage(list, { id: 'a-0', role: 'assistant', requestId: 'req-1', text: 'A' }, { requestId: 'req-1' });
    list = [...list, { id: 'req-2', role: 'user', requestId: 'req-2', text: 'U2' }];
    list = insertLiveMessage(list, { id: 'c-0', role: 'assistant', requestId: 'req-2', text: 'C' }, { requestId: 'req-2' });
    // Segment B of turn 1 fires late: must anchor after a-0, not append after C.
    list = insertLiveMessage(list, { id: 'a-1', role: 'assistant', requestId: 'req-1', text: 'B' }, {
      afterIds: ['a-0'],
      requestId: 'req-1',
    });
    expect(msgTexts(list)).toEqual(['U1', 'A', 'B', 'U2', 'C']);
  });

  it('places tool chains after their user turn and before any assistant reply', () => {
    let list: Msg[] = [
      { id: 'req-1', role: 'user', requestId: 'req-1', text: 'U1' },
      { id: 'a-0', role: 'assistant', requestId: 'req-1', text: 'A' },
    ];
    list = insertLiveMessage(list, {
      id: 'tool:c1',
      role: 'system',
      requestId: 'req-1',
      text: 'tool',
      toolActivities: [{ request_id: 'req-1' }],
    }, { requestId: 'req-1', isToolChain: true });
    expect(msgTexts(list)).toEqual(['U1', 'tool', 'A']);
  });
});

describe('SegmentRenderQueue + ChatReplyFallbacks (CABD regression)', () => {
  it('prevents CABD interleaving when turn 1 hits 3000ms HTTP fallback and turn 2 arrives via WS', () => {
    vi.useFakeTimers();
    const queue = new SegmentRenderQueue();
    const fallbacks = new ChatReplyFallbacks<{ parts: string[]; requestId: string }>();
    let messages: Msg[] = [
      { id: 'req-1', role: 'user', requestId: 'req-1', text: 'U1' },
    ];

    const scheduleParts = (parts: string[], ids: string[], requestId?: string, randomValue = 0.5) => {
      queue.schedule(parts.length, idx => {
        messages = insertLiveMessage(messages, {
          id: ids[idx],
          role: 'assistant',
          requestId,
          text: parts[idx],
        }, {
          afterIds: ids.slice(0, idx),
          requestId,
        });
      }, { flushExisting: !requestId, random: () => randomValue });
    };

    // t=0: Turn 1 HTTP reply deferred 3000ms while waiting for WS.
    fallbacks.defer('send', { msgId: 'ws-1', normalizedHash: 'ab' }, {
      parts: ['A', 'B'],
      requestId: 'req-1',
    }, 3000, payload => {
      scheduleParts(payload.parts, ['m-a', 'm-b'], payload.requestId, 0.2);
    }, 'req-1');

    // t=200ms: User sends Turn 2 and WS delivers C/D immediately (D gets a longer random delay).
    vi.advanceTimersByTime(200);
    queue.flushPending();
    messages = [...messages, { id: 'req-2', role: 'user', requestId: 'req-2', text: 'U2' }];
    scheduleParts(['C', 'D'], ['m-c', 'm-d'], 'req-2', 0.95);
    expect(msgTexts(messages)).toEqual(['U1', 'U2', 'C']);

    // Advance past Turn 1 fallback (3000ms) and both segment timers.
    vi.advanceTimersByTime(4000);
    expect(msgTexts(messages)).toEqual(['U1', 'A', 'B', 'U2', 'C', 'D']);
  });

  it('flushes earlier proactive segments before starting a second proactive reply', () => {
    vi.useFakeTimers();
    const queue = new SegmentRenderQueue();
    let messages: Msg[] = [];

    const scheduleProactive = (parts: string[], ids: string[]) => {
      queue.schedule(parts.length, idx => {
        messages = insertLiveMessage(messages, {
          id: ids[idx],
          role: 'assistant',
          text: parts[idx],
        }, { afterIds: ids.slice(0, idx) });
      }, { flushExisting: true, random: () => 0.8 });
    };

    scheduleProactive(['A', 'B'], ['p1-0', 'p1-1']);
    expect(msgTexts(messages)).toEqual(['A']);

    vi.advanceTimersByTime(200);
    scheduleProactive(['C', 'D'], ['p2-0', 'p2-1']);
    // Proactive 1's pending segment B flushes cleanly before C lands.
    expect(msgTexts(messages)).toEqual(['A', 'B', 'C']);

    vi.advanceTimersByTime(1500);
    expect(msgTexts(messages)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('clears pending timers on unmount without emitting extra segments', () => {
    vi.useFakeTimers();
    const queue = new SegmentRenderQueue();
    let messages: Msg[] = [];

    queue.schedule(2, idx => {
      messages = [...messages, { id: `m-${idx}`, role: 'assistant', text: `seg-${idx}` }];
    }, { random: () => 0.5 });
    expect(msgTexts(messages)).toEqual(['seg-0']);

    queue.clear();
    vi.advanceTimersByTime(2000);
    expect(msgTexts(messages)).toEqual(['seg-0']);
  });
});
