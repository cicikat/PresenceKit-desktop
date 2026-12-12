import { afterEach, describe, expect, it, vi } from 'vitest';
import { authHold, clearAuthHold, rememberAuthFailure, retrySeconds, startupProbe } from './authRecovery';

afterEach(() => {
  clearAuthHold();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('credential correction', () => {
  it('holds a rejected credential across reloads until manual verification', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key) });
    const verify = vi.fn().mockRejectedValue('HTTP 401');
    for (let n = 0; n < 15; n++) await expect(startupProbe(verify)).rejects.toBeDefined();
    expect(verify).toHaveBeenCalledTimes(1);
    expect([...storage.values()]).toEqual(['0']);
    clearAuthHold();
    expect(authHold()).toBeNull();
  });

  it('honors the complete retry deadline without automatic verification', async () => {
    vi.useFakeTimers();
    rememberAuthFailure('HTTP 429|retry_after=300');
    vi.advanceTimersByTime(299_001);
    rememberAuthFailure('HTTP 401');
    expect(retrySeconds()).toBe(1);
    vi.advanceTimersByTime(1000);
    const verify = vi.fn();
    await expect(startupProbe(verify)).rejects.toBeDefined();
    expect(verify).not.toHaveBeenCalled();
    clearAuthHold();
    await startupProbe(verify);
    expect(verify).toHaveBeenCalledOnce();
  });

  it('does not turn ordinary network failures into permanent auth holds', async () => {
    await expect(startupProbe(async () => { throw new Error('network'); })).rejects.toThrow();
    expect(authHold()).toBeNull();
  });
});
