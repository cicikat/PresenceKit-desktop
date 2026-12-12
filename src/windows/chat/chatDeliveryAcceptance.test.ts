import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendChat, uploadDocument, getChatRequest } from '../../shared/api/backend';
import type { RealitySessionSnapshot } from '../../shared/api/sessionScope';
import { ChatDeliveryAcceptance } from './chatDeliveryAcceptance';
import type { ChatMsg } from './chatPanelUtils';

const api = vi.hoisted(() => ({ invoke: vi.fn(), live: vi.fn(), capture: vi.fn() }));
vi.mock('../../shared/api/authGate', () => ({
  invokeGated: api.invoke, isRealitySessionCurrent: api.live, captureRealitySession: api.capture,
}));

const requestId = 'dc-1797062400000-1234567890abcdef1234567890abcdef';
const turnId = 'canonical-a';
const body = 'First complete paragraph。\nSecond complete paragraph。';
const scope: RealitySessionSnapshot = { generation: 7, grant: { owner_id: 'fixture-owner',
  char_id: 'fixture-character', session_id: 'fixture-session', expires_at: Date.now() / 1000 + 3600,
  domain: 'reality', connection_key: 'fixture-connection' } };
const proof = { v: 1, channel: 'desktop', char_id: scope.grant.char_id, turn_id: turnId,
  request_id: requestId, expires_at: Math.floor(Date.now() / 1000 + 90), proof: 'f'.repeat(64) };
const response = { emotion: 'neutral', reply: body, turn_id: turnId, request_id: requestId,
  char_id: scope.grant.char_id, domain: 'reality', critical_written: true, delivery_receipt: proof };
const rows: ChatMsg[] = body.split('\n').map((text, i) => ({
  id: 'row-' + i, text, turnId, requestId, role: 'assistant', time: 1,
}));

function harness() {
  let committed: ChatMsg[] = [];
  let hidden = false;
  const tracker = new ChatDeliveryAcceptance();
  return {
    tracker,
    commit(messages: ChatMsg[] = rows) { committed = messages; tracker.flush(() => committed, () => hidden); },
    hide() { hidden = true; },
    track: (incoming: Awaited<ReturnType<typeof sendChat>>) => tracker.track(incoming, requestId, () => false),
  };
}

const submitted = () => api.invoke.mock.calls.filter(([command]) => command === 'confirm_chat_delivery_receipt');
async function send(overrides: Record<string, unknown> = {}) {
  api.invoke.mockResolvedValueOnce({ ...response, ...overrides });
  return sendChat('fixture prompt', undefined, undefined, undefined, requestId);
}

beforeEach(() => {
  api.invoke.mockReset().mockResolvedValue(undefined);
  api.live.mockReset().mockResolvedValue(true);
  api.capture.mockReset().mockResolvedValue(scope);
});

describe('canonical desktop delivery acceptance', () => {
  it('does not leak proof, waits for the whole accepted reply, and submits once under its original grant', async () => {
    const h = harness();
    const result = await send();
    expect(result).not.toHaveProperty('delivery_receipt');
    h.track(result);
    h.commit(rows.map(r => ({ ...r, isStreaming: true, streamingDone: true })));
    h.commit(rows.slice(0, 1));
    h.commit(rows.map(r => ({ ...r, requestId: 'unrelated' })));
    h.commit(rows.map(r => ({ ...r, text: 'different' })));
    h.commit(rows.map(r => ({ ...r, deleted: 'withdrawn' })));
    expect(submitted()).toEqual([]);
    h.commit();
    await vi.waitFor(() => expect(submitted()).toEqual([
      ['confirm_chat_delivery_receipt', { receipt: proof }, scope],
    ]));
    h.track(await send());
    h.commit();
    expect(submitted()).toHaveLength(1);
  });

  it.each([
    { ...response, delivery_receipt: undefined },
    { ...response, critical_written: false },
    { ...response, state: 'stopped' },
    { ...response, state: 'interrupted' },
    { ...response, incomplete: true },
    { ...response, reply: '' },
    { ...response, domain: 'dream' },
    { ...response, delivery_receipt: { ...proof, channel: 'mobile' } },
    { ...response, delivery_receipt: { ...proof, char_id: 'other-character' } },
    { ...response, delivery_receipt: { ...proof, turn_id: 'wrong-turn' } },
    { ...response, delivery_receipt: { ...proof, request_id: 'wrong-request' } },
    { ...response, delivery_receipt: { ...proof, expires_at: 1 } },
    { ...response, delivery_receipt: { ...proof, proof: '\n'.repeat(64) } },
    { ...response, delivery_receipt: { ...proof, extra: 'private' } },
  ])('ignores absent or invalid evidence %#', async (invalid) => {
    const h = harness();
    h.track(await send(invalid));
    h.commit();
    await Promise.resolve();
    expect(submitted()).toHaveLength(0);
  });

  it('does not submit across a character/token swap or a deletion before native dispatch', async () => {
    const h = harness();
    api.live.mockResolvedValueOnce(false);
    h.track(await send());
    h.commit();
    await Promise.resolve();
    expect(submitted()).toHaveLength(0);
    const next = harness();
    let checkGate!: (valid: boolean) => void;
    api.live.mockImplementationOnce(() => new Promise(resolve => { checkGate = resolve; }));
    next.track(await send());
    next.commit();
    next.hide();
    checkGate(true);
    await Promise.resolve();
    expect(submitted()).toHaveLength(0);
  });

  it('uses the same acceptance gate for completed recovery and attachment results', async () => {
    api.invoke.mockResolvedValueOnce({ status: 'completed', request_id: requestId, turn_id: turnId,
      result: response });
    const result = await getChatRequest(requestId, 'fixture-role');
    const h = harness();
    h.track(result!.result!);
    expect(result!.result).not.toHaveProperty('delivery_receipt');
    h.commit(rows.map(r => ({ ...r, requestId: undefined, historyDate: '2026-12-12' })));
    await vi.waitFor(() => expect(submitted()).toHaveLength(1));
    expect(api.invoke).toHaveBeenCalledWith('get_chat_request', { requestId }, scope);
    const u = harness();
    api.invoke.mockResolvedValueOnce({ ...response, stored_path: 'fixture-upload' });
    u.track(await uploadDocument('fixture.png', 'fixture upload', requestId));
    u.commit();
    await vi.waitFor(() => expect(submitted()).toHaveLength(2));
    expect(api.invoke).toHaveBeenCalledWith('upload_document',
      { filePath: 'fixture.png', message: 'fixture upload', requestId }, scope);
  });

  it('a failed ACK never repeats or fails an accepted chat', async () => {
    const h = harness();
    const outgoing = await send();
    api.invoke.mockRejectedValueOnce(new Error('fixture receipt unavailable'));
    h.track(outgoing);
    h.commit();
    await vi.waitFor(() => expect(submitted()).toHaveLength(1));
    h.commit();
    expect(api.invoke.mock.calls.map(([cmd]) => cmd)).toEqual(['send_chat', 'confirm_chat_delivery_receipt']);
  });
});
