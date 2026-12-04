import { describe, expect, it } from 'vitest';
import {
  isCredentialRequestExpired,
  isCredentialRequestPending,
  maskedSecretLabel,
  normalizeVaultKind,
} from './vaultModel';

describe('vaultModel', () => {
  it('normalizes unknown kinds to password', () => {
    expect(normalizeVaultKind('api_key')).toBe('api_key');
    expect(normalizeVaultKind('bogus')).toBe('password');
    expect(normalizeVaultKind(undefined)).toBe('password');
    expect(normalizeVaultKind(null)).toBe('password');
  });

  it('treats expires_at (epoch seconds) at or before now as expired', () => {
    const nowMs = 1_700_000_000_000;
    expect(isCredentialRequestExpired({ expires_at: 1_700_000_000 }, nowMs)).toBe(true);
    expect(isCredentialRequestExpired({ expires_at: 1_699_999_999 }, nowMs)).toBe(true);
    expect(isCredentialRequestExpired({ expires_at: 1_700_000_001 }, nowMs)).toBe(false);
  });

  it('never expires a request without a usable expires_at', () => {
    expect(isCredentialRequestExpired({ expires_at: null })).toBe(false);
    expect(isCredentialRequestExpired({ expires_at: undefined })).toBe(false);
  });

  it('only pending (or status-less) requests count as pending', () => {
    expect(isCredentialRequestPending({ status: 'pending' })).toBe(true);
    expect(isCredentialRequestPending({ status: '' })).toBe(true);
    expect(isCredentialRequestPending({ status: 'cancelled' })).toBe(false);
    expect(isCredentialRequestPending({ status: 'submitted' })).toBe(false);
  });

  it('falls back to the full mask when no preview exists', () => {
    expect(maskedSecretLabel('••••ab')).toBe('••••ab');
    expect(maskedSecretLabel('')).toBe('••••••••');
    expect(maskedSecretLabel(undefined)).toBe('••••••••');
    expect(maskedSecretLabel(null)).toBe('••••••••');
  });
});
