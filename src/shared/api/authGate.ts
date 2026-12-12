import { RealitySessions, realityCommands, SessionPreparationError, type RealityGrant, type RealitySessionSnapshot } from './sessionScope';
import { getActiveCharacterInfo, subscribeActiveCharacter } from '../activeCharacter';
import { onClientConfigChange } from './config';
import { t } from '../i18n';
import { invoke } from '@tauri-apps/api/core';
import { rememberAuthFailure } from './authRecovery';
import { classifyHttpError } from './httpError';
import { runtimeDiagnostics } from '../runtimeDiagnostics';

// 全局"本地 token 失效"信号：任意经 invokeGated() 的请求收到 401，就置位。401 永远不会
// 自己重试变好（后端语义），因此这里不做重试，只广播一次状态，由 App 根组件的引导页门禁
// （src/features/onboarding/）订阅并接管界面，等用户重新填写 token 后清零（cc-tasks/35 §1/§2）。
const realitySessions = new RealitySessions();
realitySessions.selectCharacter(getActiveCharacterInfo().id);
subscribeActiveCharacter(info => realitySessions.selectCharacter(info.id));
let connectionRevision = 0;
onClientConfigChange(() => { connectionRevision++; realitySessions.invalidateConnection(); });

function rejectCredential(revision: number, error: unknown, probe = false) {
  if (revision !== connectionRevision) return;
  const failure = classifyHttpError(error);
  if (failure.kind === 'unauthorized' || (probe && failure.kind === 'rateLimited')) {
    rememberAuthFailure(error);
    setAuthInvalid(true);
  }
}
let authInvalid = false;
const listeners = new Set<(invalid: boolean) => void>();

export function getAuthInvalid(): boolean {
  return authInvalid;
}

export function setAuthInvalid(invalid: boolean): void {
  if (authInvalid === invalid) return;
  authInvalid = invalid;
  listeners.forEach(listener => listener(invalid));
}

export function onAuthInvalidChange(listener: (invalid: boolean) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// backend.ts 的共享请求层：所有走后端 HTTP 的 Tauri command 都应经过这层，而不是各自裸调用
// invoke()（cc-tasks/35 §2 "不许各调用点自己写"）。401 在这里统一置位全局门禁信号；不在这里
// 做重试 —— 一次性动作（发消息等）交给调用方展示错误，轮询交给 backoffPoll.ts 的调度器处理。
export async function captureRealitySession(): Promise<RealitySessionSnapshot> {
  const revision = connectionRevision;
  try {
    if (authInvalid) throw new Error('auth_invalid');
    const charId = getActiveCharacterInfo().id;
    realitySessions.selectCharacter(charId);
    const generation = realitySessions.identityGeneration;
    const connectionKey = await invoke<string>('reality_connection_key');
    if (generation !== realitySessions.identityGeneration) throw new Error('session_scope_stale');
    const grant = await realitySessions.acquire(charId, connectionKey, async () => {
      console.info('[reality-session]', { command: 'open_reality_session', time: Date.now(),
        generation: realitySessions.generation, dispatched: false, recovery: 'binding' });
      try {
        const result = await invoke<RealityGrant>('open_reality_session', { charId });
        console.info('[reality-session]', { command: 'open_reality_session', time: Date.now(),
          generation: realitySessions.generation, ttl: Math.round(result.expires_at - Date.now() / 1000), recovery: 'bound' });
        return result;
      } catch (error) {
        console.info('[reality-session]', { command: 'open_reality_session', time: Date.now(),
          generation: realitySessions.generation, status: classifyHttpError(error).status, recovery: 'failed' });
        throw error;
      }
    });
    if (!realitySessions.owns(grant) || getActiveCharacterInfo().id !== charId) throw new Error('session_scope_stale');
    return Object.freeze({ grant, generation: realitySessions.generation });
  } catch (error) {
    rejectCredential(revision, error, true);
    throw preparationError(error);
  }
}

export async function isRealitySessionCurrent(scope: RealitySessionSnapshot): Promise<boolean> {
  const revision = connectionRevision;
  const current = () => !authInvalid && scope.generation === realitySessions.generation &&
    scope.grant.char_id === getActiveCharacterInfo().id && scope.grant.expires_at > Date.now() / 1000;
  if (!current()) return false;
  try {
    const connection = await invoke<string>('reality_connection_key');
    return current() && scope.grant.connection_key === connection;
  } catch (error) {
    rejectCredential(revision, error);
    return false;
  }
}

function preparationError(error: unknown): SessionPreparationError {
  if (error instanceof SessionPreparationError) return error;
  const raw = error instanceof Error ? error.message : String(error);
  // 附带工单 B：后端 character_unavailable（建会话没带/带错 char_id）必须显示
  // 真因，不许吞成笼统的「连不上」；客户端本地无角色（session_scope_required）
  // 是同一回事，同样口径。
  if (raw.includes('character_unavailable') || raw.includes('session_scope_required')) {
    return new SessionPreparationError(t('chat.send.characterUnavailable'));
  }
  const status = classifyHttpError(error).status;
  return new SessionPreparationError(t(status === 401 || status === 403 ? 'chat.send.sessionDenied' : 'chat.send.sessionUnavailable'));
}

export async function invokeGated<T>(cmd: string, args?: Record<string, unknown>, frozen?: RealitySessionSnapshot): Promise<T> {
  const revision = connectionRevision;
  let scope: RealitySessionSnapshot | undefined;
  try {
    if (authInvalid) throw new Error('auth_invalid');
    if (realityCommands.has(cmd)) {
      try {
        scope = frozen ?? await captureRealitySession();
        if (!await isRealitySessionCurrent(scope)) throw new Error('session_scope_stale');
        args = { ...args, sessionId: scope.grant.session_id, connectionKey: scope.grant.connection_key };
      } catch (error) {
        rejectCredential(revision, error);
        throw preparationError(error);
      }
    }
    const result = await runtimeDiagnostics.measureCommand(cmd, () => invoke<T>(cmd, args));
    return result;
  } catch (err) {
    const classified = classifyHttpError(err);
    rejectCredential(revision, err);
    const raw = err instanceof Error ? err.message : String(err);
    // Only the exact admission code can invalidate; never replay the failed operation.
    if (scope && raw === 'HTTP 404: session_not_found') {
      const invalidated = realitySessions.invalidate(scope);
      console.info('[reality-session]', { command: cmd, time: Date.now(), generation: scope.generation,
        ttl: Math.max(0, Math.round(scope.grant.expires_at - Date.now() / 1000)),
        code: 'session_not_found', dispatched: true, recovery: invalidated ? 'invalidated' : 'stale-ignored' });
      throw preparationError(err);
    }
    if (scope && (classified.status === 401 || classified.status === 403 || raw === 'HTTP 404: character_unavailable')) {
      throw preparationError(err);
    }
    throw err;
  }
}
