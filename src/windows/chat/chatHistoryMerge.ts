import { mergeToolActivity, type ToolActivity } from '../../shared/api/toolActivity';

// Pure reconciliation between the authoritative chat-log history and the
// locally rendered messages (Phase C of the conversation-ordering work order).
//
// Invariants enforced here:
// - History messages keep deterministic, stable ids (see stableHistoryId), so
//   a refresh never remounts the whole React tree.
// - Local messages that history has not absorbed yet are re-inserted at their
//   causal position (previous relative order), never blindly appended:
//   a stale tool chain must not jump below the newest message, and two
//   in-flight turns must not interleave as A_user -> B_user -> A_asst -> B_asst.
// - A tool chain that belongs to a turn already covered by history, or that
//   predates the newest committed history anchor and is no longer running,
//   is dropped instead of being pushed to the tail.

export interface MergeableMessage {
  id: string;
  renderKey?: string;
  role: string;
  text?: string;
  time?: number;
  historyDate?: string;
  turnId?: string;
  // Backend `user_turn_id` (GPT review, option 1): the user footer's id,
  // kept as a separate read-only grouping key. It is never promoted to the
  // canonical turnId; the display layer may only use it to group an
  // unanswered turn's user bubble with its tool chains.
  userTurnId?: string;
  requestId?: string;
  wsMsgId?: string;
  delivery?: string;
  replyIdentity?: { turn_id?: string };
  toolActivities?: ToolActivity[];
}

// Deliveries whose user bubble must survive a background refresh even though
// history has not persisted the turn yet (work order Phase C.2 lists
// sending/processing/unknown/failed; interrupted_unknown is the same
// "execution state unknown, retry still offered" situation, so it is kept
// too rather than silently losing the bubble and its retry draft).
const PENDING_DELIVERIES = new Set(['sending', 'processing', 'unknown', 'failed', 'interrupted_unknown']);

export function stableHistoryId(parts: {
  date: string;
  entryIndex: number;
  partIndex?: number;
  role: 'user' | 'assistant' | 'narration' | 'raw_fallback';
  turnId?: string;
  requestId?: string;
  chainId?: string;
}): string {
  const part = parts.partIndex ?? 0;
  if (parts.chainId) return `tool:${parts.chainId}`;
  if (parts.role === 'raw_fallback') return `hist:${parts.date}:raw`;
  if (parts.turnId) return `hist:${parts.date}:turn:${parts.turnId}:${parts.role}:${part}`;
  if (parts.role === 'user' && parts.requestId) return `hist:${parts.date}:req:${parts.requestId}:user`;
  return `hist:${parts.date}:${parts.entryIndex}:${parts.role}:${part}`;
}

// The backend /chat-log ordering contract emits a turn's tool activities as
// standalone entries sorted *before* the merged {user, assistant} entry
// (order() gives tools (anchor, 1, ...) and the turn (anchor, 2, ...)), so
// the raw entry order renders tool -> user -> assistant while the live
// stream shows user -> tool -> assistant. History rendering must therefore
// re-insert each tool chain into its turn: after the turn's user bubble and
// before its assistant reply, keyed by turn_id. For unanswered turns (no
// canonical turn_id anywhere) the user bubble's userTurnId is the read-only
// grouping key (option 1 above). Tools with no matching user bubble in the
// list (autonomy chains, orphans) keep their standalone position untouched.
export function groupToolsIntoTurns<T extends MergeableMessage>(messages: readonly T[]): T[] {
  const userKeyOf = (item: T): string | undefined =>
    item.role === 'user' ? (item.turnId ?? item.userTurnId) : undefined;
  const toolKeyOf = (item: T): string | undefined => {
    if (!item.toolActivities?.length) return undefined;
    return item.turnId ?? item.toolActivities[0].turn_id;
  };

  const userKeys = new Set<string>();
  for (const item of messages) {
    const key = userKeyOf(item);
    if (key) userKeys.add(key);
  }

  const toolsByKey = new Map<string, T[]>();
  const moving = new Set<T>();
  for (const item of messages) {
    const key = toolKeyOf(item);
    if (!key || !userKeys.has(key)) continue;
    const list = toolsByKey.get(key) ?? [];
    list.push(item);
    toolsByKey.set(key, list);
    moving.add(item);
  }
  if (moving.size === 0) return [...messages];

  const result: T[] = [];
  const emittedFor = new Set<string>();
  for (const item of messages) {
    if (moving.has(item)) continue;
    result.push(item);
    const key = userKeyOf(item);
    if (key && toolsByKey.has(key) && !emittedFor.has(key)) {
      emittedFor.add(key);
      result.push(...toolsByKey.get(key)!);
    }
  }
  return result;
}

export interface HistoryMergeInput<T extends MergeableMessage> {
  previous: readonly T[];
  history: readonly T[];
  // request_id -> canonical identity known from receipts/HTTP replies; lets a
  // pending user bubble (whose local id is its request id) recognise that
  // history already absorbed its turn under a turn_id.
  knownRequestTurns?: ReadonlyMap<string, { turn_id?: string } | undefined>;
  // ws msg_id -> canonical turn_id known from WS/HTTP aliases; lets live
  // assistant bubbles without an attached turnId yet match history on refresh.
  knownMsgTurns?: ReadonlyMap<string, string>;
}

export function mergeHistoryMessages<T extends MergeableMessage>(input: HistoryMergeInput<T>): T[] {
  const { previous, history } = input;
  const knownRequestTurns = input.knownRequestTurns ?? new Map<string, { turn_id?: string } | undefined>();
  const knownMsgTurns = input.knownMsgTurns ?? new Map<string, string>();
  const result: T[] = [...history];

  const historyAssistantTurns = new Set<string>();
  const historyUserTurns = new Set<string>();
  const historyUserRequests = new Set<string>();
  const historyUserIndexByRequest = new Map<string, number>();
  const historyUserIndexByTurn = new Map<string, number>();
  const historyAssistantIndicesByTurn = new Map<string, number[]>();
  let latestHistoryTime = 0;
  history.forEach((item, index) => {
    if (item.turnId) {
      if (item.role === 'assistant') {
        historyAssistantTurns.add(item.turnId);
        const indices = historyAssistantIndicesByTurn.get(item.turnId) ?? [];
        indices.push(index);
        historyAssistantIndicesByTurn.set(item.turnId, indices);
      }
      if (item.role === 'user') {
        historyUserTurns.add(item.turnId);
        if (!historyUserIndexByTurn.has(item.turnId)) historyUserIndexByTurn.set(item.turnId, index);
      }
    }
    if (item.role === 'user' && item.requestId) {
      historyUserRequests.add(item.requestId);
      if (!historyUserIndexByRequest.has(item.requestId)) historyUserIndexByRequest.set(item.requestId, index);
    }
    if (typeof item.time === 'number' && item.time > latestHistoryTime) latestHistoryTime = item.time;
  });

  const adoptRenderKey = (resultIndex: number | undefined, live: T) => {
    if (resultIndex === undefined) return;
    const target = result[resultIndex];
    const key = live.renderKey ?? live.id;
    if (!target.renderKey && key) result[resultIndex] = { ...target, renderKey: key };
  };

  const historyIndexById = new Map<string, number>();
  result.forEach((item, index) => { if (!historyIndexById.has(item.id)) historyIndexById.set(item.id, index); });

  // Ids of local user bubbles that survive the merge; an in-flight tool chain
  // anchored to one of these turns is kept with it.
  const keptLocalUserKeys = new Set<string>();
  for (const item of previous) {
    if (item.role !== 'user' || !item.delivery || !PENDING_DELIVERIES.has(item.delivery)) continue;
    const absorbed = historyUserRequests.has(item.id)
      || (item.turnId !== undefined && historyUserTurns.has(item.turnId))
      || historyUserTurns.has(knownRequestTurns.get(item.id)?.turn_id ?? item.replyIdentity?.turn_id ?? '');
    if (!absorbed) {
      keptLocalUserKeys.add(item.id);
      if (item.turnId) keptLocalUserKeys.add(item.turnId);
      if (item.requestId) keptLocalUserKeys.add(item.requestId);
    }
  }

  // Insert `item` right after the last already-placed message that preceded
  // it in `previous`. When a predecessor was absorbed into a
  // history entry, `placedAlias` preserves its causal anchor in `result`.
  const placed = new Set<string>(result.map(item => item.id));
  const placedAlias = new Map<string, string>();
  const insertInCausalOrder = (item: T, previousIndex: number) => {
    let insertAt = -1;
    for (let i = previousIndex - 1; i >= 0; i--) {
      const rawPredecessorId = previous[i].id;
      const predecessorId = placedAlias.get(rawPredecessorId) ?? rawPredecessorId;
      if (!placed.has(predecessorId)) continue;
      const at = result.findIndex(entry => entry.id === predecessorId);
      if (at >= 0) { insertAt = at + 1; break; }
    }
    // The first visible pending turn can lose its predecessor on a page
    // refresh. Preserve its successor, including a newly adopted history id.
    if (insertAt < 0 || result[insertAt - 1]?.role === 'no_more' || result[insertAt - 1]?.role === 'divider') {
      insertAt = -1;
      for (let i = previousIndex + 1; i < previous.length; i++) {
        const id = placedAlias.get(previous[i].id) ?? previous[i].id;
        if (!placed.has(id)) continue;
        insertAt = result.findIndex(entry => entry.id === id);
        if (insertAt >= 0) break;
      }
      const time = item.time;
      if (insertAt < 0 && item.role === 'user' && time && time > 0) {
        insertAt = result.findIndex(entry => entry.role === 'user' && (entry.time ?? 0) > time);
      }
    }
    if (insertAt < 0) result.push(item);
    else result.splice(insertAt, 0, item);
    placed.add(item.id);
  };

  const adoptedAssistantCursor = new Map<string, number>();

  // Do not splice while the history indexes still refer to the original array.
  const insertions: [T, number][] = [];
  previous.forEach((pending, previousIndex) => {
    const existingIndex = historyIndexById.get(pending.id);
    if (existingIndex !== undefined) {
      // Same stable id already in history: fold any locally known tool
      // activity into the authoritative copy instead of duplicating it, and
      // preserve any live renderKey across repeated background refreshes.
      const saved = result[existingIndex];
      let next = saved;
      if (pending.renderKey && !next.renderKey) {
        next = { ...next, renderKey: pending.renderKey };
      }
      if (pending.toolActivities?.length && saved !== pending) {
        const activities = pending.toolActivities.reduce(mergeToolActivity, saved.toolActivities ?? []);
        next = { ...next, toolActivities: activities };
      }
      if (next !== saved) result[existingIndex] = next;
      placedAlias.set(pending.id, saved.id);
      return;
    }

    if (pending.toolActivities?.length) {
      // Live tool chains are standalone `tool:<chain_id>` messages; their turn
      // linkage lives on the activities themselves (request_id, and turn_id
      // once the backend display projection carries it).
      const firstActivity = pending.toolActivities[0] as ToolActivity & { turn_id?: string };
      const activityRequestId = pending.requestId ?? firstActivity.request_id;
      const linkedTurn = pending.turnId ?? firstActivity.turn_id
        ?? (activityRequestId ? knownRequestTurns.get(activityRequestId)?.turn_id : undefined);
      const coveredByHistory = (linkedTurn !== undefined && (historyAssistantTurns.has(linkedTurn) || historyUserTurns.has(linkedTurn)))
        || (pending.turnId !== undefined && historyAssistantTurns.has(pending.turnId))
        || (activityRequestId !== undefined && historyUserRequests.has(activityRequestId));
      if (coveredByHistory) return; // History owns this turn now; never re-push its tools to the tail.
      const running = pending.toolActivities.some(activity => activity.status === 'running');
      const anchoredToKeptUser = keptLocalUserKeys.has(pending.id)
        || (pending.turnId !== undefined && keptLocalUserKeys.has(pending.turnId))
        || (activityRequestId !== undefined && keptLocalUserKeys.has(activityRequestId));
      const stale = !running && !anchoredToKeptUser
        && typeof pending.time === 'number' && pending.time > 0
        && latestHistoryTime > 0 && pending.time < latestHistoryTime;
      if (stale) return; // Superseded chain from an earlier turn: dropping beats tail-jumping.
      insertions.push([pending, previousIndex]);
      return;
    }

    if (pending.role === 'user' && !pending.historyDate) {
      const requestKey = pending.requestId ?? pending.id;
      const resolvedTurn = pending.turnId ?? knownRequestTurns.get(pending.id)?.turn_id ?? pending.replyIdentity?.turn_id ?? '';
      const absorbedIndex = historyUserIndexByRequest.get(requestKey)
        ?? (pending.turnId !== undefined ? historyUserIndexByTurn.get(pending.turnId) : undefined)
        ?? (resolvedTurn ? historyUserIndexByTurn.get(resolvedTurn) : undefined);
      if (absorbedIndex !== undefined) {
        adoptRenderKey(absorbedIndex, pending);
        placedAlias.set(pending.id, result[absorbedIndex].id);
        return;
      }
      if (pending.delivery && PENDING_DELIVERIES.has(pending.delivery)) {
        insertions.push([pending, previousIndex]);
      }
      return;
    }

    if (pending.role === 'assistant' && !pending.historyDate) {
      // Live reply not yet absorbed by history. Replies whose turn history
      // already carries are dropped to avoid duplicates, transferring their
      // renderKey so absorbed bubbles do not remount.
      const userIdxForRequest = pending.requestId !== undefined ? historyUserIndexByRequest.get(pending.requestId) : undefined;
      const resolvedTurn = pending.turnId
        ?? (pending.wsMsgId ? knownMsgTurns.get(pending.wsMsgId) : undefined)
        ?? (pending.requestId ? knownRequestTurns.get(pending.requestId)?.turn_id : undefined)
        ?? (userIdxForRequest !== undefined ? history[userIdxForRequest]?.turnId : undefined);
      if (resolvedTurn && historyAssistantTurns.has(resolvedTurn)) {
        const partIdx = adoptedAssistantCursor.get(resolvedTurn) ?? 0;
        adoptedAssistantCursor.set(resolvedTurn, partIdx + 1);
        const targetIndices = historyAssistantIndicesByTurn.get(resolvedTurn);
        const targetIndex = targetIndices?.[partIdx];
        adoptRenderKey(targetIndex, pending);
        if (targetIndex !== undefined) placedAlias.set(pending.id, result[targetIndex].id);
        return;
      }
      insertions.push([pending, previousIndex]);
    }
    // Anything else (dividers, markers, settled bubbles) is history's job.
  });
  for (const [item, index] of insertions) insertInCausalOrder(item, index);

  return result;
}
