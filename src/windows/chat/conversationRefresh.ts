// Pure refresh-gating for the conversation control plane (Phase C.1 of the
// conversation-ordering work order).
//
// Invariant: control-plane state churn (queued / running / committing) must
// never trigger a full history reload. Only real history changes do:
// a turn being committed by someone else, deleted, restored, or stopped and
// persisted. When the backend already splits `history_revision` out of
// `revision`, that counter is authoritative; on legacy backends we fall back
// to scanning /conversation/mutations since the last seen revision and
// classifying each mutation ourselves.

export interface ConversationMutationLike {
  revision: number;
  kind: string;
  state?: string;
  request_id?: string;
  turn_id?: string;
}

// Mutation kinds that rewrite the visible history list. `execution_state` is
// the legacy catch-all kind: its payload state decides (see below).
export const HISTORY_MUTATION_KINDS = new Set([
  'turn_deleted',
  'turn_restored',
  'turn_committed',
  'turn_stopped',
  'turn_pending',
  'deletion',
  'restore',
]);

const EXECUTION_CHURN_STATES = new Set(['queued', 'running', 'committing', 'stop_requested']);

export function isHistoryMutation(mutation: ConversationMutationLike, ownPendingRequestIds: ReadonlySet<string>): boolean {
  if (HISTORY_MUTATION_KINDS.has(mutation.kind)) return true;
  if (mutation.kind === 'execution_state' || mutation.kind === 'execution') {
    const state = mutation.state ?? '';
    if (EXECUTION_CHURN_STATES.has(state)) return false;
    // A stopped turn is persisted as a visible history entry.
    if (state === 'stopped') return true;
    // A completed turn we did not send ourselves (another device, a wake /
    // proactive turn) is a real addition to the visible history. Our own
    // in-flight requests render through the send path, not a reload.
    if (state === 'completed') return !(mutation.request_id && ownPendingRequestIds.has(mutation.request_id));
    return false;
  }
  return false;
}

export type ConversationRefreshDecision = 'refresh' | 'defer' | 'none';

export interface ConversationRefreshInput {
  previousRevision?: number;
  nextRevision: number;
  previousHistoryRevision?: number;
  nextHistoryRevision?: number;
  // Mutations since previousRevision; only consulted on the legacy path
  // (when the backend does not send history_revision).
  mutations?: readonly ConversationMutationLike[];
  ownPendingRequestIds: ReadonlySet<string>;
  // True while this client is sending or streaming a reply: a history reload
  // right now would rebuild the list under the user's just-sent bubble.
  busy: boolean;
}

export function decideConversationRefresh(input: ConversationRefreshInput): ConversationRefreshDecision {
  let historyChanged = false;
  if (input.nextHistoryRevision !== undefined) {
    historyChanged = input.previousHistoryRevision !== undefined
      && input.nextHistoryRevision !== input.previousHistoryRevision;
    // First snapshot only establishes the baseline.
  } else if (input.previousRevision !== undefined && input.nextRevision !== input.previousRevision) {
    historyChanged = (input.mutations ?? []).some(mutation => isHistoryMutation(mutation, input.ownPendingRequestIds));
  }
  if (!historyChanged) return 'none';
  return input.busy ? 'defer' : 'refresh';
}
