import { describe, expect, it } from 'vitest';
import { mergeHistoryMessages, stableHistoryId, type MergeableMessage } from './chatHistoryMerge';
import type { ToolActivity } from '../../shared/api/toolActivity';

type Msg = MergeableMessage;

const tool = (chainId: string, status: ToolActivity['status'], extra: Partial<ToolActivity> = {}): ToolActivity => ({
  type: 'tool_activity', event_id: `ev-${chainId}-${status}`, chain_id: chainId,
  char_id: 'char-1', source: 'reality', origin: 'chat', tool_name: 'search',
  status, ts: 100, ...extra,
});

const user = (id: string, extra: Partial<Msg> = {}): Msg => ({ id, role: 'user', text: `u:${id}`, time: 1000, ...extra });
const asst = (id: string, extra: Partial<Msg> = {}): Msg => ({ id, role: 'assistant', text: `a:${id}`, time: 2000, ...extra });
const ids = (msgs: Msg[]) => msgs.map(m => m.id);

describe('stableHistoryId', () => {
  it('is deterministic across refreshes for the same entry', () => {
    const a = stableHistoryId({ date: '2026-12-03', entryIndex: 4, partIndex: 1, role: 'assistant', turnId: 't-1' });
    const b = stableHistoryId({ date: '2026-12-03', entryIndex: 9, partIndex: 1, role: 'assistant', turnId: 't-1' });
    expect(a).toBe(b); // entryIndex drift must not change a turn-bound id
    expect(a).toBe('hist:2026-12-03:turn:t-1:assistant:1');
  });

  it('falls back to request id, then to entry position', () => {
    expect(stableHistoryId({ date: '2026-12-03', entryIndex: 2, role: 'user', requestId: 'dc-1' }))
      .toBe('hist:2026-12-03:req:dc-1:user');
    expect(stableHistoryId({ date: '2026-12-03', entryIndex: 2, partIndex: 0, role: 'user' }))
      .toBe('hist:2026-12-03:2:user:0');
    expect(stableHistoryId({ date: '2026-12-03', entryIndex: 0, role: 'raw_fallback' }))
      .toBe('hist:2026-12-03:raw');
    expect(stableHistoryId({ date: '2026-12-03', entryIndex: 0, role: 'system' as never, chainId: 'c-9' }))
      .toBe('tool:c-9');
  });
});

describe('mergeHistoryMessages', () => {
  it('keeps a sending user bubble at the tail with its delivery state during a background refresh', () => {
    const history = [user('hist:2026-12-03:turn:t-1:user:0', { turnId: 't-1', historyDate: '2026-12-03' }),
      asst('hist:2026-12-03:turn:t-1:assistant:0', { turnId: 't-1', historyDate: '2026-12-03' })];
    const sending = user('dc-req-2', { delivery: 'sending', time: 3000 });
    const merged = mergeHistoryMessages({ previous: [...history, sending], history });
    expect(ids(merged)).toEqual([...ids(history), 'dc-req-2']);
    expect(merged[merged.length - 1].delivery).toBe('sending');
  });

  it('drops a user bubble history already absorbed (by request id or by known turn)', () => {
    const history = [user('hist:2026-12-03:turn:t-2:user:0', { turnId: 't-2', requestId: 'dc-req-2', historyDate: '2026-12-03' })];
    const byRequest = mergeHistoryMessages({
      previous: [user('dc-req-2', { delivery: 'processing', time: 3000 })], history,
    });
    expect(ids(byRequest)).toEqual(ids(history));
    const byTurn = mergeHistoryMessages({
      previous: [user('dc-req-9', { delivery: 'unknown', time: 3000 })], history,
      knownRequestTurns: new Map([['dc-req-9', { turn_id: 't-2' }]]),
    });
    expect(ids(byTurn)).toEqual(ids(history));
  });

  it('never tail-jumps a stale tool chain that history no longer returns', () => {
    const history = [user('hist:2026-12-03:turn:t-2:user:0', { turnId: 't-2', historyDate: '2026-12-03', time: 5000 }),
      asst('hist:2026-12-03:turn:t-2:assistant:0', { turnId: 't-2', historyDate: '2026-12-03', time: 6000 })];
    const staleTool: Msg = { id: 'tool:chain-old', role: 'system', text: '', time: 1500, toolActivities: [tool('chain-old', 'success')] };
    const merged = mergeHistoryMessages({ previous: [staleTool, ...history], history });
    expect(ids(merged)).toEqual(ids(history));
  });

  it('drops a tool chain whose turn history now covers, and folds activities when the chain id matches', () => {
    const historyTool: Msg = { id: 'tool:chain-1', role: 'system', text: '', time: 1500, historyDate: '2026-12-03', toolActivities: [tool('chain-1', 'running', { event_id: 'ev-1' })] };
    const history = [user('hist:2026-12-03:turn:t-1:user:0', { turnId: 't-1', historyDate: '2026-12-03' }),
      historyTool,
      asst('hist:2026-12-03:turn:t-1:assistant:0', { turnId: 't-1', historyDate: '2026-12-03' })];
    const localTool: Msg = { id: 'tool:chain-1', role: 'system', text: '', time: 1500, toolActivities: [tool('chain-1', 'success', { event_id: 'ev-1' })] };
    const merged = mergeHistoryMessages({ previous: [localTool], history });
    expect(ids(merged)).toEqual(ids(history));
    expect(merged[1].toolActivities?.[0].status).toBe('success');
  });

  it('keeps two in-flight turns in causal order instead of interleaving them', () => {
    const history = [user('hist:2026-12-03:turn:t-0:user:0', { turnId: 't-0', historyDate: '2026-12-03', time: 500 }),
      asst('hist:2026-12-03:turn:t-0:assistant:0', { turnId: 't-0', historyDate: '2026-12-03', time: 600 })];
    const aUser = user('dc-a', { delivery: 'processing', time: 1000 });
    const aAsst = asst('live-a', { time: 2000 });
    const bUser = user('dc-b', { delivery: 'sending', time: 3000 });
    const bAsst = asst('live-b', { time: 4000 });
    const merged = mergeHistoryMessages({ previous: [...history, aUser, aAsst, bUser, bAsst], history });
    expect(ids(merged)).toEqual([...ids(history), 'dc-a', 'live-a', 'dc-b', 'live-b']);
  });

  it('keeps the in-flight tool chain between its user bubble and the live reply', () => {
    const history = [user('hist:2026-12-03:turn:t-0:user:0', { turnId: 't-0', historyDate: '2026-12-03', time: 500 })];
    const pendingUser = user('dc-a', { delivery: 'processing', time: 1000 });
    const liveTool: Msg = { id: 'tool:chain-live', role: 'system', text: '', time: 1500, toolActivities: [tool('chain-live', 'running', { request_id: 'dc-a' })] };
    const liveAsst = asst('live-a', { time: 2000 });
    const merged = mergeHistoryMessages({ previous: [...history, pendingUser, liveTool, liveAsst], history });
    expect(ids(merged)).toEqual([...ids(history), 'dc-a', 'tool:chain-live', 'live-a']);
  });

  it('drops a live reply whose turn history already carries, keeping the history copy', () => {
    const history = [asst('hist:2026-12-03:turn:t-1:assistant:0', { turnId: 't-1', historyDate: '2026-12-03' })];
    const merged = mergeHistoryMessages({ previous: [asst('live-dup', { turnId: 't-1' })], history });
    expect(ids(merged)).toEqual(ids(history));
  });
});
