import { afterEach, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('../presenceNag', () => ({ isPresenceNagEnabled: () => false }));
vi.mock('../activeCharacter', () => ({ getActiveCharacterInfo: () => ({ id: 'character' }) }));
import { invoke } from '@tauri-apps/api/core';
import { wsClient } from './ws';
import type { DesktopActionPayload } from './types';

const internal = wsClient as unknown as { connectionId: number | null; _handleAction: (id: string, action: DesktopActionPayload) => Promise<void> };
afterEach(() => { internal.connectionId = null; vi.clearAllMocks(); });
it('acknowledges retired toy invites without opening a surface or invoking hardware', async () => {
  internal.connectionId = 17;
  await internal._handleAction('retired', { type: 'toy_invite' });
  expect(invoke).toHaveBeenCalledExactlyOnceWith('native_ws_send', {
    connectionId: 17, message: JSON.stringify({ type: 'ack', msg_id: 'retired', ok: true }),
  });
});
it('still delivers neighboring dream invites and acknowledges them', async () => {
  internal.connectionId = 17;
  const dream = vi.fn(), off = wsClient.on('dream_invite', dream);
  try {
    await internal._handleAction('dream', { type: 'dream_invite' });
    expect(dream).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledWith('native_ws_send', { connectionId: 17, message: JSON.stringify({ type: 'ack', msg_id: 'dream', ok: true }) });
  } finally { off(); }
});
