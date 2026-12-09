import { beforeEach, expect, it, vi } from 'vitest';

// 附带工单 B 回归：建会话被后端以 character_unavailable 拒绝（没带/带错
// char_id）时，端上必须给出真因文案，不许吞成笼统的 sessionUnavailable。
const state = vi.hoisted(() => ({ char: 'first', connection: 'connection', invoke: vi.fn(), failure: 'HTTP 422: character_unavailable' }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: state.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
vi.mock('../activeCharacter', () => ({ getActiveCharacterInfo: () => ({ id: state.char }), subscribeActiveCharacter: () => () => {} }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('../runtimeDiagnostics', () => ({ runtimeDiagnostics: { measureCommand: (_cmd: string, call: () => unknown) => call() } }));

beforeEach(() => {
  vi.resetModules();
  state.char = 'first';
  state.failure = 'HTTP 422: character_unavailable';
  state.invoke.mockReset().mockImplementation(async (cmd: string) => {
    if (cmd === 'reality_connection_key') return state.connection;
    if (cmd === 'open_reality_session') throw state.failure;
    return { reply: 'hello' };
  });
});

it('surfaces character_unavailable as its own message, not the generic connect failure', async () => {
  const { captureRealitySession } = await import('./authGate');
  await expect(captureRealitySession()).rejects.toThrow('chat.send.characterUnavailable');
});

it('surfaces the 404 spelling of character_unavailable the same way', async () => {
  state.failure = 'HTTP 404: character_unavailable';
  const { captureRealitySession } = await import('./authGate');
  await expect(captureRealitySession()).rejects.toThrow('chat.send.characterUnavailable');
});

it('keeps unrelated binding failures on the generic message', async () => {
  state.failure = 'HTTP 500';
  const { captureRealitySession } = await import('./authGate');
  await expect(captureRealitySession()).rejects.toThrow('chat.send.sessionUnavailable');
});
