import { describe, expect, it, vi } from 'vitest';
import { RealitySessions, type RealityGrant } from './sessionScope';

const grant = (char = 'first', connection = 'connection'): RealityGrant => ({
  session_id: `session-${char}`, char_id: char, owner_id: 'owner', domain: 'reality',
  expires_at: Date.now() / 1000 + 3600, connection_key: connection,
});

describe('Reality session lifecycle', () => {
  it('coalesces binding, renews expired grants once without replaying operations', async () => {
    const sessions = new RealitySessions();
    const value = grant();
    const bind = vi.fn(async () => value);
    expect(await Promise.all([sessions.acquire('first', 'connection', bind), sessions.acquire('first', 'connection', bind)]))
      .toEqual([value, value]);
    expect(bind).toHaveBeenCalledTimes(1);
    const renewed = { ...value, session_id: 'renewed', expires_at: value.expires_at + 3600 };
    bind.mockResolvedValue(renewed);
    expect(await Promise.all([sessions.acquire('first', 'connection', bind, value.expires_at + 1), sessions.acquire('first', 'connection', bind, value.expires_at + 1)])).toEqual([renewed, renewed]);
    expect(bind).toHaveBeenCalledTimes(2);
  });

  it('binds a new role or connection and rejects a late previous-role grant', async () => {
    const sessions = new RealitySessions();
    let finish!: (value: RealityGrant) => void;
    const old = sessions.acquire('first', 'connection', () => new Promise(resolve => { finish = resolve; }));
    expect((await sessions.acquire('second', 'connection', async () => grant('second'))).char_id).toBe('second');
    finish(grant());
    await expect(old).rejects.toThrow('session_scope_stale');
    expect((await sessions.acquire('second', 'other', async () => grant('second', 'other'))).connection_key).toBe('other');
  });

  it('does not silently replace a failed or mismatched session', async () => {
    const sessions = new RealitySessions();
    const bind = vi.fn(async () => { throw new Error('HTTP 403'); });
    await expect(sessions.acquire('first', 'connection', bind)).rejects.toThrow('HTTP 403');
    await expect(sessions.acquire('first', 'connection', bind)).rejects.toThrow('HTTP 403');
    expect(bind).toHaveBeenCalledTimes(1);
    await expect(sessions.acquire('other', 'connection', async () => grant())).rejects.toThrow('session_scope_stale');
  });
});

it('retries transient binding failures on the next operation', async () => {
  const sessions = new RealitySessions();
  const bind = vi.fn().mockRejectedValueOnce(new Error('network offline')).mockResolvedValue(grant());
  await expect(sessions.acquire('first', 'connection', bind)).rejects.toThrow('offline');
  await expect(sessions.acquire('first', 'connection', bind)).resolves.toMatchObject({ session_id: 'session-first' });
  expect(bind).toHaveBeenCalledTimes(2);
});

it('compare-invalidates only the old generation and pins the owner on renewal', async () => {
  const sessions = new RealitySessions();
  const first = await sessions.acquire('first', 'connection', async () => grant());
  const old = { grant: first, generation: sessions.generation };
  expect(sessions.invalidate(old)).toBe(true);
  const next = await sessions.acquire('first', 'connection', async () => ({ ...grant(), session_id: 'new' }));
  expect(sessions.invalidate(old)).toBe(false);
  expect(await sessions.acquire('first', 'connection', async () => grant())).toBe(next);
  expect(sessions.invalidate({ grant: next, generation: sessions.generation })).toBe(true);
  await expect(sessions.acquire('first', 'connection', async () => ({ ...grant(), owner_id: 'other' }))).rejects.toThrow('session_scope_stale');
});

it.each([401, 403])('does not renew a denied binding (%s)', async status => {
  const sessions = new RealitySessions();
  const bind = vi.fn().mockRejectedValue(new Error(`HTTP ${status}`));
  await expect(sessions.acquire('first', 'connection', bind)).rejects.toThrow();
  await expect(sessions.acquire('first', 'connection', bind)).rejects.toThrow();
  expect(bind).toHaveBeenCalledTimes(1);
});

it.each([{ domain: 'dream' }, { connection_key: 'other' }, { owner_id: '' }, { char_id: 'other' }])('fails closed for mismatched grants %j', async patch => {
  const sessions = new RealitySessions();
  await expect(sessions.acquire('first', 'connection', async () => ({ ...grant(), ...patch }))).rejects.toThrow('session_scope_stale');
});

it('does not let a late failed binding clear a new role binding', async () => {
  const sessions = new RealitySessions();
  let reject!: (error: Error) => void;
  const old = sessions.acquire('first', 'connection', () => new Promise((_, fail) => { reject = fail; }));
  const rejected = expect(old).rejects.toThrow('offline');
  await Promise.resolve();
  const current = await sessions.acquire('second', 'connection', async () => grant('second'));
  reject(new Error('offline'));
  await rejected;
  expect(await sessions.acquire('second', 'connection', async () => grant('second'))).toBe(current);
});

it('keeps Unicode and dotted identities distinct across A to B to A', async () => {
  const sessions = new RealitySessions();
  for (const id of ['fixture_ascii', '角色测试', 'Cafe\u0301', 'fixture.v1', 'fixture_ascii']) {
    const value = await sessions.acquire(id, 'connection', async () => grant(id));
    expect(value.char_id).toBe(id);
    expect(JSON.parse(JSON.stringify(value)).char_id).toBe(id);
  }
  await expect(sessions.acquire('角色测试', 'connection', async () => grant('fixture_ascii')))
    .rejects.toThrow('session_scope_stale');
});
