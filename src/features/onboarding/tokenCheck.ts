import type { TokenStatus } from '../../shared/api/connectionSettings';
import { classifyHttpError } from '../../shared/api/httpError';

export const TOKEN_CHECK_TIMEOUT_MS = 8_000;

export class TokenCheckTimeoutError extends Error {
  constructor() { super('token status check timed out'); this.name = 'TokenCheckTimeoutError'; }
}

export type StartupTokenGateResult =
  | { kind: 'ok'; reason: null }
  | { kind: 'blocked'; reason: string | null };

export async function checkTokenStatus(
  getStatus: () => Promise<TokenStatus>,
  timeoutMs = TOKEN_CHECK_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<TokenStatus> {
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  return new Promise<TokenStatus>((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => finishReject(new TokenCheckTimeoutError()), timeoutMs);
    const cleanup = () => {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    };
    const finishResolve = (value: TokenStatus) => { if (settled) return; settled = true; cleanup(); resolve(value); };
    const finishReject = (error: unknown) => { if (settled) return; settled = true; cleanup(); reject(error); };
    const abort = () => finishReject(new DOMException('aborted', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    getStatus().then(finishResolve, finishReject);
  });
}

/** Probe a locally configured token at most once before mounting AppRoot.
 * Rejections due to 401/429 block the gate immediately so child views cannot
 * fire a parallel burst of 401s and trigger the backend IP rate-limit ban.
 * Offline/network errors still allow mounting so start-frontend-first works. */
export async function resolveStartupTokenGate(
  getStatus: () => Promise<TokenStatus>,
  verifySaved: () => Promise<unknown>,
): Promise<StartupTokenGateResult> {
  const status = await getStatus();
  if (!status.configured) return { kind: 'blocked', reason: null };
  try {
    await verifySaved();
    return { kind: 'ok', reason: null };
  } catch (error) {
    const classified = classifyHttpError(error);
    if (classified.kind === 'unauthorized' || classified.kind === 'rateLimited') {
      return { kind: 'blocked', reason: classified.message };
    }
    return { kind: 'ok', reason: null };
  }
}
