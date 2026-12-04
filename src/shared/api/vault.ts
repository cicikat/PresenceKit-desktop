// Credential Vault owner API (PR-4 §1.2). All calls go through invokeGated
// to the vault_* Tauri commands (Rust bridges to the backend /vault/* REST
// API with the configured login token). Plaintext secrets exist only in
// the return value of revealVaultCredential and in caller component state:
// never persisted, never logged.
import { invokeGated } from './authGate';
import type { VaultCredential } from './types';

export interface VaultCredentialCreate {
  label: string;
  secret_value: string;
  kind: string;
  site_name: string;
  url: string;
  username: string;
  notes: string;
  enabled: boolean;
  credential_request_id?: string;
}

export type VaultCredentialPatch = Partial<{
  label: string;
  secret_value: string;
  kind: string;
  site_name: string;
  url: string;
  username: string;
  notes: string;
  enabled: boolean;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeCredential(value: unknown): VaultCredential | null {
  if (!isRecord(value) || typeof value.credential_id !== 'string') return null;
  return {
    credential_id: value.credential_id,
    label: typeof value.label === 'string' ? value.label : '',
    kind: typeof value.kind === 'string' ? value.kind : 'password',
    site_name: typeof value.site_name === 'string' ? value.site_name : '',
    url: typeof value.url === 'string' ? value.url : '',
    username: typeof value.username === 'string' ? value.username : '',
    notes: typeof value.notes === 'string' ? value.notes : '',
    enabled: value.enabled !== false,
    secret_value: typeof value.secret_value === 'string' ? value.secret_value : undefined,
    secret_preview: typeof value.secret_preview === 'string' ? value.secret_preview : undefined,
  };
}

export async function listVaultCredentials(): Promise<VaultCredential[]> {
  const response = await invokeGated<unknown>('vault_list_credentials');
  const raw = isRecord(response) && Array.isArray(response.credentials) ? response.credentials : [];
  return raw
    .map(item => normalizeCredential(item))
    .filter((item): item is VaultCredential => item !== null);
}

export async function createVaultCredential(body: VaultCredentialCreate): Promise<VaultCredential> {
  const response = await invokeGated<unknown>('vault_create_credential', { body });
  const created = isRecord(response) ? normalizeCredential(response.credential) : null;
  if (!created) throw new Error('vault_create_unreadable');
  return created;
}

export async function revealVaultCredential(credentialId: string): Promise<string> {
  const response = await invokeGated<unknown>('vault_reveal_credential', { credentialId });
  if (!isRecord(response) || typeof response.secret_value !== 'string') {
    throw new Error('vault_reveal_unreadable');
  }
  return response.secret_value;
}

export async function patchVaultCredential(credentialId: string, body: VaultCredentialPatch): Promise<VaultCredential> {
  const response = await invokeGated<unknown>('vault_patch_credential', { credentialId, body });
  const updated = isRecord(response) ? normalizeCredential(response.credential) : null;
  if (!updated) throw new Error('vault_patch_unreadable');
  return updated;
}

export async function deleteVaultCredential(credentialId: string): Promise<void> {
  await invokeGated('vault_delete_credential', { credentialId });
}

export async function cancelVaultRequest(requestId: string): Promise<void> {
  await invokeGated('vault_cancel_request', { requestId });
}
