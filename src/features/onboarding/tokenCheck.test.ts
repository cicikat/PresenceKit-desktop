import { describe, expect, it, vi } from 'vitest';
import { checkTokenStatus, resolveStartupTokenGate, TokenCheckTimeoutError } from './tokenCheck';

describe('token status check', () => {
  it('returns a successful configured status without delaying the caller', async () => {
    await expect(checkTokenStatus(async () => ({ configured: true, prefix: 'emt_' }))).resolves.toEqual({ configured: true, prefix: 'emt_' });
  });

  it('returns a bounded timeout instead of waiting forever', async () => {
    vi.useFakeTimers();
    try {
      const result = checkTokenStatus(() => new Promise(() => {}), 50);
      const assertion = expect(result).rejects.toBeInstanceOf(TokenCheckTimeoutError);
      await vi.advanceTimersByTimeAsync(50);
      await assertion;
    } finally { vi.useRealTimers(); }
  });

  it('can be cancelled without letting the pending request win later', async () => {
    const controller = new AbortController();
    const result = checkTokenStatus(() => new Promise(() => {}), 1000, controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('resolveStartupTokenGate', () => {
  it('blocks immediately without remote probe when token is unconfigured', async () => {
    const verify = vi.fn();
    await expect(resolveStartupTokenGate(async () => ({ configured: false, prefix: '' }), verify))
      .resolves.toEqual({ kind: 'blocked', reason: null });
    expect(verify).not.toHaveBeenCalled();
  });

  it('passes when configured token verifies once', async () => {
    const verify = vi.fn().mockResolvedValue({ label: 'desktop', scopes: ['chat'] });
    await expect(resolveStartupTokenGate(async () => ({ configured: true, prefix: 'emt_' }), verify))
      .resolves.toEqual({ kind: 'ok', reason: null });
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('blocks on 401 or 429 from the single probe instead of mounting child callers', async () => {
    await expect(resolveStartupTokenGate(
      async () => ({ configured: true, prefix: 'emt_' }),
      async () => { throw new Error('HTTP 401: token 无效'); },
    )).resolves.toEqual({ kind: 'blocked', reason: 'HTTP 401: token 无效' });

    await expect(resolveStartupTokenGate(
      async () => ({ configured: true, prefix: 'emt_' }),
      async () => { throw new Error('HTTP 429: 认证失败次数过多，来源 IP 已被临时限制，稍后重试|retry_after=300'); },
    )).resolves.toEqual({ kind: 'blocked', reason: 'HTTP 429: 认证失败次数过多，来源 IP 已被临时限制，稍后重试' });
  });

  it('allows mounting when backend is offline so start-frontend-first continues to work', async () => {
    await expect(resolveStartupTokenGate(
      async () => ({ configured: true, prefix: 'emt_' }),
      async () => { throw new Error('连接失败，请检查后端地址'); },
    )).resolves.toEqual({ kind: 'ok', reason: null });
  });
});
