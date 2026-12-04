// Pure, side-effect-free helpers for the Credential Vault UI (PR-4 §1.2).
// Kept import-free so vitest can cover them without the Tauri/WS import
// chain (same convention as wsActionParams.ts).
import type { CredentialRequestPayload, VaultCredentialKind } from './types';

export const VAULT_KINDS: readonly VaultCredentialKind[] = [
  'password', 'api_key', 'token', 'cookie', 'ssh_key', 'other',
];

export function normalizeVaultKind(kind: string | undefined | null): VaultCredentialKind {
  return (VAULT_KINDS as readonly string[]).includes(kind ?? '')
    ? (kind as VaultCredentialKind)
    : 'password';
}

/** expires_at is epoch seconds (backend time.time()); missing = not expired. */
export function isCredentialRequestExpired(
  request: Pick<CredentialRequestPayload, 'expires_at'>,
  nowMs: number = Date.now(),
): boolean {
  if (typeof request.expires_at !== 'number' || !Number.isFinite(request.expires_at)) return false;
  return request.expires_at * 1000 <= nowMs;
}

export function isCredentialRequestPending(
  request: Pick<CredentialRequestPayload, 'status'>,
): boolean {
  return !request.status || request.status === 'pending';
}

/** What the list row shows while the secret is not revealed. */
export function maskedSecretLabel(preview: string | undefined | null): string {
  return preview && preview.trim() ? preview : '••••••••';
}
