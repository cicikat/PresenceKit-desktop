import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getChatRequest, uploadDocument, sendChat, transcribeAudio, deleteCharacterAvatar, getPromptAssets, invalidatePromptAssetsCache, patchPromptAssets, uploadCharacterAvatar, pollVideoCallCamera, submitVideoCallCameraFrame, closeVideoCallCamera } from './backend';

const { invokeGated, scope } = vi.hoisted(() => ({ invokeGated: vi.fn(), scope: { generation: 1,
  grant: { session_id: 'fixture-session', char_id: 'fixture-character', owner_id: 'fixture-owner',
    domain: 'reality', expires_at: Date.now() / 1000 + 3600, connection_key: 'fixture-connection' } } }));
vi.mock('./authGate', () => ({ invokeGated, captureRealitySession: async () => scope, isRealitySessionCurrent: async () => true }));
afterEach(() => vi.unstubAllGlobals());

it('preserves a session refusal before upload and recognizes status-only attachment errors', async () => {
  const { SessionPreparationError } = await import('./sessionScope');
  const refusal = new SessionPreparationError('refused');
  invokeGated.mockRejectedValueOnce(refusal);
  await expect(uploadDocument('photo.png', '')).rejects.toBe(refusal);
  invokeGated.mockRejectedValueOnce('HTTP 413');
  await expect(uploadDocument('photo.png', '')).rejects.toMatchObject({ kind: 'size_limit' });
});

describe('receipt reads stay read-only and scoped', () => {
  it('coalesces concurrent reads and releases the slot after a failed query', async () => {
    vi.stubGlobal('navigator', {});
    invokeGated.mockReset();
    let reject!: (error: Error) => void;
    invokeGated.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    const first = getChatRequest('request', 'backend/character');
    const second = getChatRequest('request', 'backend/character');
    expect(second).toBe(first);
    await vi.waitFor(() => expect(reject).toBeTypeOf('function'));
    reject(new Error('offline'));
    await expect(first).rejects.toThrow('offline');
    invokeGated.mockResolvedValueOnce({ request_id: 'request', status: 'unknown' });
    await getChatRequest('request', 'backend/character');
    expect(invokeGated.mock.calls).toEqual([
      ['get_chat_request', { requestId: 'request' }, scope], ['get_chat_request', { requestId: 'request' }, scope],
    ]);
  });

  it('skips a read owned by another WebView and allows the next check', async () => {
    invokeGated.mockReset();
    const request = vi.fn().mockImplementationOnce(async (_key, _options, callback) => callback(null))
      .mockImplementationOnce(async (_key, _options, callback) => callback({ name: 'lock' }));
    vi.stubGlobal('navigator', { locks: { request } });
    expect(await getChatRequest('request', 'backend/character')).toBeUndefined();
    expect(invokeGated).not.toHaveBeenCalled();
    invokeGated.mockResolvedValueOnce({ request_id: 'request', status: 'completed' });
    expect(await getChatRequest('request', 'backend/character')).toMatchObject({ status: 'completed' });
    expect(invokeGated).toHaveBeenCalledExactlyOnceWith('get_chat_request', { requestId: 'request' }, scope);
  });
});

const assets = (avatarUrl: string | null) => ({
  characters: [{ id: 'a', label: 'A', avatar_url: avatarUrl }],
  lorebooks: [], jailbreaks: [], dream_presets: [], world_cards: [],
  active: { active_character: 'a', enabled_lorebooks: [], enabled_jailbreaks: [] },
});

describe('prompt asset mutation cache boundary', () => {
  beforeEach(() => {
    invokeGated.mockReset();
    invalidatePromptAssetsCache();
  });

  it('preserves routing status and leaves absent fields unknown', async () => {
    const response = assets(null);
    Object.assign(response.characters[0], { model_routing: null, effective_profile: 'default', resolved_chat_preset: 'local', resolved_chat_model: 'example', global_profile: 'default', binding_source: 'global', chat_configured: false });
    invokeGated.mockResolvedValueOnce(response).mockResolvedValueOnce(assets(null));
    expect((await getPromptAssets()).characters[0]).toMatchObject({ model_routing: null, effective_profile: 'default', resolved_chat_preset: 'local', resolved_chat_model: 'example', global_profile: 'default', binding_source: 'global', chat_configured: false });
    const missing = (await getPromptAssets({ force: true })).characters[0];
    expect(missing.model_routing).toBeUndefined();
    expect(missing.chat_configured).toBeUndefined();
  });

  it('drops a prior connection’s pending lookup even after the replacement has settled', async () => {
    const { invalidateClientConfig } = await import('./config');
    let finishOld!: (value: unknown) => void;
    const next = assets(null);
    next.characters[0].id = 'b'; next.active.active_character = 'b';
    invokeGated.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValueOnce(next);
    const old = getPromptAssets();
    invalidateClientConfig();
    const fresh = await getPromptAssets();
    finishOld(assets('/stale.png'));
    expect((await old).active.active_character).toBe('b');
    expect(fresh).toEqual(await getPromptAssets());
    expect(invokeGated).toHaveBeenCalledTimes(2);
  });

  it('an old request follows the fresh request after a character switch', async () => {
    let finishOld!: (value: unknown) => void;
    let finishNew!: (value: unknown) => void;
    const next = assets(null);
    next.characters[0].id = 'b'; next.active.active_character = 'b';
    invokeGated.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValueOnce({ active: next.active })
      .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
    const old = getPromptAssets();
    await patchPromptAssets({ active_character: 'b' });
    const fresh = getPromptAssets();
    finishOld(assets('/stale.png'));
    await Promise.resolve();
    finishNew(next);
    expect((await old).active.active_character).toBe('b');
    expect(await fresh).toEqual(await getPromptAssets());
    expect(invokeGated).toHaveBeenCalledTimes(3);
  });

  it('retries after failure and invalidation without retaining an old cache', async () => {
    invokeGated.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(assets('/fresh.png'));
    await expect(getPromptAssets()).rejects.toThrow('offline');
    invalidatePromptAssetsCache();
    expect((await getPromptAssets()).characters[0].avatar_url).toBe('/fresh.png');
  });

  it('invalidates prompt assets after avatar upload and deletion', async () => {
    invokeGated
      .mockResolvedValueOnce(assets('/old.png'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(assets('/new.png'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(assets(null));
    expect((await getPromptAssets()).characters[0].avatar_url).toBe('/old.png');
    await uploadCharacterAvatar('a', { type: 'image/png', arrayBuffer: async () => new ArrayBuffer(0) } as File);
    expect((await getPromptAssets()).characters[0].avatar_url).toBe('/new.png');
    await deleteCharacterAvatar('a');
    expect((await getPromptAssets()).characters[0].avatar_url).toBeNull();
    expect(invokeGated).toHaveBeenCalledWith('upload_character_avatar', expect.any(Object));
    expect(invokeGated).toHaveBeenCalledWith('delete_character_avatar', { charId: 'a' });
  });
});

describe('chat transport compatibility', () => {
  it('adds the call marker only while the in-call camera authorization is live', async () => {
    invokeGated.mockReset(); invokeGated.mockResolvedValue({ reply: 'ok' });
    for (const active of [true, false]) {
      await sendChat('check', undefined, undefined, undefined, undefined, {active: () => active, observationId: 'ready'});
      expect(invokeGated).toHaveBeenLastCalledWith('send_chat', active ?
        {message: 'check', videoCallCameraContext: true, videoObservationId: 'ready'} : {message: 'check'}, scope);
    }
    await sendChat('no ID yet', undefined, undefined, undefined, undefined, {active: () => true});
    expect(invokeGated).toHaveBeenLastCalledWith('send_chat', {message:'no ID yet',videoCallCameraContext:true}, scope);
  });
  it('keeps original single-path upload and forwards buffered media in one command', async () => {
    invokeGated.mockReset(); invokeGated.mockResolvedValue({ reply: 'ok' });
    await uploadDocument('photo.png', 'caption');
    expect(invokeGated).toHaveBeenLastCalledWith('upload_document', { filePath: 'photo.png', message: 'caption' });
    const attachments = [{ filename: 'paste.png', dataB64: 'aGVsbG8=' }, { filePath: 'second.png' }];
    await uploadDocument(attachments, 'together');
    expect(invokeGated).toHaveBeenLastCalledWith('upload_document', { attachments, message: 'together' });
    await sendChat('reply', { text: 'my own message', ts: 123 });
    expect(invokeGated).toHaveBeenLastCalledWith('send_chat', { message: 'reply', replyTo: { text: 'my own message', ts: 123 } }, scope);
  });

  it('forwards a structured replyTo on upload without splicing it into the message', async () => {
    invokeGated.mockReset(); invokeGated.mockResolvedValue({ reply: 'ok' });
    const replyTo = { text: 'quoted text', ts: 456, message_id: 'msg-9', focus_text: 'selected bubble', segment_index: 1 };
    await uploadDocument('photo.png', 'clean caption', 'req-1', replyTo);
    expect(invokeGated).toHaveBeenLastCalledWith('upload_document', {
      filePath: 'photo.png', message: 'clean caption', requestId: 'req-1', replyTo,
    }, scope);
  });
});

it('forwards a voice receipt once and drops it when transcript is edited', async () => {
  invokeGated.mockReset();
  invokeGated.mockResolvedValue({ reply: 'fixture reply', msg_id: 'fixture-message' });
  invokeGated.mockResolvedValueOnce({ text: 'hello', audio_perception_id: 'fixture-receipt' });
  await transcribeAudio('fixture-audio');
  await sendChat('hello');
  expect(invokeGated).toHaveBeenLastCalledWith('send_chat', { message: 'hello', audioPerceptionId: 'fixture-receipt' }, scope);
  await sendChat('hello');
  expect(invokeGated).toHaveBeenLastCalledWith('send_chat', { message: 'hello' }, scope);
  invokeGated.mockResolvedValueOnce({ text: 'hello', audio_perception_id: 'fixture-receipt' });
  await transcribeAudio('fixture-audio');
  await sendChat('edited');
  expect(invokeGated).toHaveBeenLastCalledWith('send_chat', { message: 'edited' }, scope);
});

it('keeps camera tool frame transport separate from chat and screen observation', async () => {
  invokeGated.mockReset();
  invokeGated.mockResolvedValue(undefined);
  await pollVideoCallCamera();
  await submitVideoCallCameraFrame('fresh-request', 'image-data');
  await closeVideoCallCamera();
  expect(invokeGated.mock.calls).toEqual([
    ['poll_video_call_camera'],
    ['submit_video_call_camera_frame', { requestId: 'fresh-request', frameB64: 'image-data' }],
    ['close_video_call_camera'],
  ]);
});
