import { classifyHttpError } from './httpError';

// Persist only a retry deadline. Zero means manual retry; no credential or server identifier.
const KEY = 'presencekit.auth.manualRetry';
let fallback: number | null = null;

function persist(deadline: number | null) {
  fallback = deadline;
  try {
    if (deadline === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(deadline));
  } catch { /* in-memory hold still applies */ }
}

export function authHold(): number | null {
  try {
    const value = localStorage.getItem(KEY);
    if (value !== null && Number.isFinite(Number(value))) return Number(value);
  } catch { /* storage unavailable */ }
  return fallback;
}

export function retrySeconds() {
  return Math.max(0, Math.ceil(((authHold() ?? 0) - Date.now()) / 1000));
}

export function rememberAuthFailure(error: unknown) {
  const failure = classifyHttpError(error);
  if (failure.kind === 'rateLimited') {
    persist(Math.max(authHold() ?? 0, Date.now() + 1000 * (failure.retryAfterSeconds ?? 300)));
  } else if (failure.kind === 'unauthorized' && authHold() === null) {
    persist(0);
  }
}

export function clearAuthHold() { persist(null); }

export async function startupProbe(verify: () => Promise<unknown>) {
  if (authHold() !== null) throw new Error('HTTP 401');
  try { return await verify(); }
  catch (error) { rememberAuthFailure(error); throw error; }
}
