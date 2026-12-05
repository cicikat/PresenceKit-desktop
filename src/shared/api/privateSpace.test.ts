import { beforeEach, describe, expect, it, vi } from 'vitest';
const gate = vi.hoisted(() => ({ captureRealitySession: vi.fn(), invokeGated: vi.fn(), isRealitySessionCurrent: vi.fn() }));
vi.mock('./authGate', () => gate);
import { loadPrivateMemories, loadTodayMoments } from './privateSpace';
const scope = { grant: { owner_id: 'owner', char_id: 'character' }, generation: 4 };
beforeEach(() => { vi.resetAllMocks(); gate.captureRealitySession.mockResolvedValue(scope); gate.isRealitySessionCurrent.mockResolvedValue(true); });
describe('private data IPC scope', () => {
  it('pins owner and character to the acquired grant', async () => {
    gate.invokeGated.mockResolvedValue({ mid_term: [], episodic: [] });
    await loadPrivateMemories();
    expect(gate.invokeGated).toHaveBeenCalledWith('load_private_memories', { ownerId: 'owner', charId: 'character' }, scope);
  });
  it('uses the dedicated today endpoint command and rejects a late character response', async () => {
    gate.invokeGated.mockResolvedValue({ date: '2026-12-05', moments: [] });
    gate.isRealitySessionCurrent.mockResolvedValue(false);
    await expect(loadTodayMoments()).rejects.toThrow('session_scope_stale');
    expect(gate.invokeGated).toHaveBeenCalledWith('load_today_moments', { ownerId: 'owner', charId: 'character' }, scope);
  });
});
