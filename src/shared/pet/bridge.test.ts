import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, getByLabel, show, emitTo } = vi.hoisted(() => ({
  invoke: vi.fn(), getByLabel: vi.fn(), show: vi.fn(), emitTo: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: { getByLabel } }));
vi.mock('@tauri-apps/api/event', () => ({ emitTo, emit: vi.fn(), listen: vi.fn() }));

import { getPetWindowState, setPetWindowVisible } from './bridge';

describe('pet lifetime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    invoke.mockResolvedValue(undefined);
    getByLabel.mockResolvedValue({ show, isVisible: async () => true });
    emitTo.mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it('destroys a surviving pet after main reload without a lookup or open', async () => {
    await setPetWindowVisible(false);
    expect(invoke.mock.calls).toEqual([['destroy_pet_window']]);
    expect(getByLabel).not.toHaveBeenCalled();
  });

  it('can reopen after the pet closed itself', async () => {
    await setPetWindowVisible(true);
    getByLabel.mockResolvedValueOnce(null);
    expect(await getPetWindowState()).toEqual({ exists: false, visible: false });
    await setPetWindowVisible(true);
    expect(invoke.mock.calls).toEqual([['ensure_pet_window'], ['ensure_pet_window']]);
    expect(show).toHaveBeenCalledTimes(2);
  });

  it('does not wait on the pet renderer to respond to a snapshot', async () => {
    emitTo.mockReturnValue(new Promise(() => {}));
    expect((await setPetWindowVisible(true)).visible).toBe(true);
    await setPetWindowVisible(false);
    expect(invoke).toHaveBeenLastCalledWith('destroy_pet_window');
  });

  it('allows retry after a stalled close without creating a pet', async () => {
    invoke.mockReturnValueOnce(new Promise(() => {}));
    const stalled = expect(setPetWindowVisible(false)).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(8000);
    await stalled;
    await setPetWindowVisible(false);
    expect(invoke.mock.calls).toEqual([['destroy_pet_window'], ['destroy_pet_window']]);
  });

  it('never shows a late open and clears the hidden native window', async () => {
    let done!: () => void;
    invoke.mockReturnValueOnce(new Promise<void>(resolve => { done = resolve; }));
    const stalled = expect(setPetWindowVisible(true)).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(8000);
    await stalled;
    done();
    await vi.advanceTimersByTimeAsync(0);
    expect(show).not.toHaveBeenCalled();
    expect(invoke.mock.calls).toEqual([['ensure_pet_window'], ['destroy_pet_window']]);
  });
});
