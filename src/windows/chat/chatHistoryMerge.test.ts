import { describe, expect, it } from 'vitest';
import { groupToolsIntoTurns, mergeHistoryMessages, stableHistoryId, type MergeableMessage } from './chatHistoryMerge';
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
  it('keeps the first interrupted turn before an adopted successor', () => {
    const old = user('old', { delivery: 'unknown' });
    const history = [user('saved', { requestId: 'next' }), asst('reply')];
    const previous = [old, user('next', { delivery: 'processing' })];
    expect(ids(mergeHistoryMessages({ previous, history }))).toEqual(['old', 'saved', 'reply']);
  });

  it('uses original user times when no neighbors survive', () => {
    const previous = [user('old', { delivery: 'unknown', time: 2000 })];
    const history = [user('before'), user('after', { time: 3000 })];
    expect(ids(mergeHistoryMessages({ previous, history }))).toEqual(['before', 'old', 'after']);
  });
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
});

describe('groupToolsIntoTurns', () => {
  const toolMsg = (id: string, chainId: string, extra: Partial<Msg> & { activityTurnId?: string } = {}): Msg => {
    const { activityTurnId, ...rest } = extra;
    return {
      id, role: 'system', text: '', time: 1500,
      toolActivities: [tool(chainId, 'success', activityTurnId ? { turn_id: activityTurnId } : {})],
      ...rest,
    };
  };

  it('re-inserts a tool emitted before its turn entry as user -> tool -> assistant', () => {
    // Backend /chat-log order: [tool entry, merged turn entry]; entriesToMsgs
    // splits the turn entry into user + assistant messages.
    const grouped = groupToolsIntoTurns([
      toolMsg('tool:chain-1', 'chain-1', { turnId: 't-1' }),
      user('hist:2026-12-03:turn:t-1:user:0', { turnId: 't-1' }),
      asst('hist:2026-12-03:turn:t-1:assistant:0', { turnId: 't-1' }),
    ]);
    expect(ids(grouped)).toEqual([
      'hist:2026-12-03:turn:t-1:user:0',
      'tool:chain-1',
      'hist:2026-12-03:turn:t-1:assistant:0',
    ]);
  });

  it('groups via the activity turn_id when the tool message itself has none', () => {
    const grouped = groupToolsIntoTurns([
      toolMsg('tool:chain-2', 'chain-2', { activityTurnId: 't-2' }),
      user('u2', { turnId: 't-2' }),
      asst('a2', { turnId: 't-2' }),
    ]);
    expect(ids(grouped)).toEqual(['u2', 'tool:chain-2', 'a2']);
  });

  it('keeps an unanswered turn\'s tool right after its user bubble via userTurnId', () => {
    const grouped = groupToolsIntoTurns([
      toolMsg('tool:chain-3', 'chain-3', { activityTurnId: 'user-side-1' }),
      user('u3', { userTurnId: 'user-side-1' }),
    ]);
    expect(ids(grouped)).toEqual(['u3', 'tool:chain-3']);
    // userTurnId is a grouping key only; it is never promoted to turnId.
    expect(grouped[0].turnId).toBeUndefined();
    expect(grouped[0].userTurnId).toBe('user-side-1');
  });

  it('leaves autonomy tools without a turn link in their standalone position', () => {
    const autonomy = toolMsg('tool:chain-auto', 'chain-auto');
    autonomy.toolActivities = [tool('chain-auto', 'success', { origin: 'autonomy' })];
    const grouped = groupToolsIntoTurns([
      user('u1', { turnId: 't-1' }),
      asst('a1', { turnId: 't-1' }),
      autonomy,
      user('u2', { turnId: 't-2' }),
    ]);
    expect(ids(grouped)).toEqual(['u1', 'a1', 'tool:chain-auto', 'u2']);
  });

  it('keeps multiple chains of one turn in order and does not cross turns', () => {
    const grouped = groupToolsIntoTurns([
      toolMsg('tool:chain-a1', 'chain-a1', { turnId: 't-a' }),
      toolMsg('tool:chain-b1', 'chain-b1', { turnId: 't-b' }),
      user('ua', { turnId: 't-a' }),
      asst('aa', { turnId: 't-a' }),
      toolMsg('tool:chain-a2', 'chain-a2', { turnId: 't-a' }),
      user('ub', { turnId: 't-b' }),
      asst('ab', { turnId: 't-b' }),
    ]);
    expect(ids(grouped)).toEqual(['ua', 'tool:chain-a1', 'tool:chain-a2', 'aa', 'ub', 'tool:chain-b1', 'ab']);
  });
});

describe('mergeHistoryMessages (absorption)', () => {
  it('drops a live reply whose turn history already carries, keeping the history copy', () => {
    const history = [asst('hist:2026-12-03:turn:t-1:assistant:0', { turnId: 't-1', historyDate: '2026-12-03' })];
    const merged = mergeHistoryMessages({ previous: [asst('live-dup', { turnId: 't-1' })], history });
    expect(ids(merged)).toEqual(ids(history));
  });

  it('preserves live renderKey across multiple refreshes for absorbed user and multi-part assistant bubbles', () => {
    const liveUser = user('dc-req-1', { requestId: 'dc-req-1', delivery: 'completed', replyIdentity: { turn_id: 't-1' } });
    const liveAsst0 = asst('m-live-0', { turnId: 't-1' });
    const liveAsst1 = asst('m-live-1', { wsMsgId: 'ws-1' });

    const history = [
      user('hist:2026-12-04:turn:t-1:user:0', { turnId: 't-1', requestId: 'dc-req-1', historyDate: '2026-12-04' }),
      asst('hist:2026-12-04:turn:t-1:assistant:0', { turnId: 't-1', historyDate: '2026-12-04' }),
      asst('hist:2026-12-04:turn:t-1:assistant:1', { turnId: 't-1', historyDate: '2026-12-04' }),
    ];

    const firstRefresh = mergeHistoryMessages({
      previous: [liveUser, liveAsst0, liveAsst1],
      history,
      knownMsgTurns: new Map([['ws-1', 't-1']]),
    });
    expect(ids(firstRefresh)).toEqual(ids(history));
    expect(firstRefresh.map(m => m.renderKey)).toEqual(['dc-req-1', 'm-live-0', 'm-live-1']);

    // Second refresh with fresh history entries must retain the adopted renderKey values.
    const secondRefresh = mergeHistoryMessages({
      previous: firstRefresh,
      history: history.map(item => ({ ...item })),
    });
    expect(ids(secondRefresh)).toEqual(ids(history));
    expect(secondRefresh.map(m => m.renderKey)).toEqual(['dc-req-1', 'm-live-0', 'm-live-1']);
  });

  it('keeps an unabsorbed live reply anchored after its absorbed user turn instead of jumping turns', () => {
    const history = [
      user('hist:2026-12-06:turn:t-0:user:0', { turnId: 't-0', historyDate: '2026-12-06' }),
      asst('hist:2026-12-06:turn:t-0:assistant:0', { turnId: 't-0', historyDate: '2026-12-06' }),
      user('hist:2026-12-06:turn:t-1:user:0', { turnId: 't-1', requestId: 'dc-req-1', historyDate: '2026-12-06' }),
    ];
    const previous = [
      history[0],
      history[1],
      user('dc-req-1', { requestId: 'dc-req-1', delivery: 'processing' }),
      asst('m-live-1', { requestId: 'dc-req-1' }),
      user('dc-req-2', { requestId: 'dc-req-2', delivery: 'sending' }),
    ];
    const merged = mergeHistoryMessages({ previous, history });
    expect(ids(merged)).toEqual([
      'hist:2026-12-06:turn:t-0:user:0',
      'hist:2026-12-06:turn:t-0:assistant:0',
      'hist:2026-12-06:turn:t-1:user:0',
      'm-live-1',
      'dc-req-2',
    ]);
  });

  it('absorbs a live assistant bubble via requestId even before turnId is attached to it', () => {
    const history = [
      user('hist:2026-12-06:turn:t-1:user:0', { turnId: 't-1', requestId: 'dc-req-1', historyDate: '2026-12-06' }),
      asst('hist:2026-12-06:turn:t-1:assistant:0', { turnId: 't-1', historyDate: '2026-12-06' }),
      asst('hist:2026-12-06:turn:t-1:assistant:1', { turnId: 't-1', historyDate: '2026-12-06' }),
    ];
    const previous = [
      user('dc-req-1', { requestId: 'dc-req-1', delivery: 'completed' }),
      asst('m-live-0', { requestId: 'dc-req-1', wsMsgId: 'ws-1' }),
      asst('m-live-1', { requestId: 'dc-req-1' }),
    ];
    const merged = mergeHistoryMessages({ previous, history });
    expect(ids(merged)).toEqual(ids(history));
    expect(merged.map(m => m.renderKey)).toEqual(['dc-req-1', 'm-live-0', 'm-live-1']);
  });
});

it('keeps the orphan request, tool chains and second user separate after a reconnect', () => {
  const base = asst('prior', {historyDate:'2026-12-13'});
  const pending = user('req-A',{delivery:'unknown',requestId:'req-A'});
  const a: Msg = {id:'tool:A',role:'system',toolActivities:Array.from({length:5}, (_,i)=>tool('A','success',{event_id:'a'+i}))};
  const b: Msg = {id:'tool:B',role:'system',toolActivities:[tool('B','success')]};
  const second = user('req-B',{requestId:'req-B',historyDate:'2026-12-13'});
  const history = [base,a,second,b,asst('result')];
  let previous=[base,pending,a,b];
  for (let i=0;i<3;i++) {
    previous=mergeHistoryMessages({history,previous});
    expect(previous.filter(m=>m.toolActivities).map(m=>[m.id,m.toolActivities!.length])).toEqual([['tool:A',5],['tool:B',1]]);
    expect(previous.filter(m=>m.role==='user').map(m=>m.id)).toEqual(['req-A','req-B']);
  }
});
