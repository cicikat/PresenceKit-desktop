import { captureRealitySession, invokeGated, isRealitySessionCurrent } from './authGate';
export interface Execution { execution_id: string; request_id: string; state: string; turn_id: string; background?: boolean }
export interface ConversationState { revision: number; history_revision?: number; executions: Execution[]; recent_terminal: Execution[]; recent_results?: Execution[]; withdrawn_requests: string[]; visibility: {turn_id: string; hidden: number; revision: number}[] }
export interface ConversationMutation { revision: number; mutation_id: string; kind: string; state?: string; request_id?: string; turn_id?: string }
export interface ConversationMutations { mutations: ConversationMutation[]; cursor: number; has_more: boolean }
export interface DeletedTurn { deletion_id: string; turn_id: string; state: string; created_at: number; revision: number }
export interface DeletedDetail extends DeletedTurn {
  history: {entry: {role: string; content: unknown}}[];
  events: {actor: string; visible_text: string}[];
  stopped: {user_text: string; assistant_text: string}[];
}
export async function conversationRequest<T>(action: string, identifier = '', body: Record<string, unknown> = {}): Promise<T> {
  const frozen = await captureRealitySession();
  const result = await invokeGated<T>('conversation_request', {action, identifier, body}, frozen);
  if (!await isRealitySessionCurrent(frozen)) throw new Error('session_scope_stale');
  return result;
}
export const operationId = () => crypto.randomUUID();
export async function getConversationState() {
  const state = await conversationRequest<ConversationState>('state');
  if (!Number.isFinite(state?.revision)
      || !Array.isArray(state.executions) || !state.executions.every(row => row && typeof row.state === 'string')
      || !Array.isArray(state.visibility) || !state.visibility.every(row => row && typeof row.turn_id === 'string')
      || (state.withdrawn_requests != null && !Array.isArray(state.withdrawn_requests))
      || (state.recent_results != null && (!Array.isArray(state.recent_results)
        || !state.recent_results.every(row => row && typeof row.request_id === 'string')))
      || (state.recent_terminal != null && (!Array.isArray(state.recent_terminal)
        || !state.recent_terminal.every(row => row && typeof row.request_id === 'string')))) {
    throw new Error('conversation_snapshot_invalid');
  }
  return state;
}
export const getConversationMutations = (after: number) => conversationRequest<ConversationMutations>('mutations', '', { after });
export function visibleConversationMessages<T extends {turnId?: string; id: string; wsMsgId?: string}>(messages: T[], hidden: Set<string>, retired: Set<string>): T[] {
  const visible = messages.filter(item => !(item.turnId && hidden.has(item.turnId)) && !retired.has(item.id) && !(item.wsMsgId && retired.has(item.wsMsgId)));
  return visible.length === messages.length ? messages : visible;
}

export function selectExecutionToStop(executions: Execution[]): Execution | undefined {
  const foreground = executions.filter(item => !item.background);
  return foreground.find(item=>item.state==='running') ?? foreground.find(item=>item.state==='stop_requested')
    ?? foreground.find(item=>item.state==='queued') ?? executions.find(item=>item.state==='running');
}
