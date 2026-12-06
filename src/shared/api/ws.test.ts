import { afterEach, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('../presenceNag', () => ({ isPresenceNagEnabled: () => false }));
vi.mock('../activeCharacter', () => ({ getActiveCharacterInfo: () => ({ id: 'character' }) }));
import { wsClient } from './ws';

const internal = wsClient as unknown as { _handleMessage: (data: string) => void };
afterEach(() => { vi.clearAllMocks(); });

it('forwards turn_id on channel_message, message_segments, and message_stream_start', () => {
  const onChannel = vi.fn();
  const onSegments = vi.fn();
  const onStreamStart = vi.fn();
  const off1 = wsClient.on('channel_message', onChannel);
  const off2 = wsClient.on('message_segments', onSegments);
  const off3 = wsClient.on('message_stream_start', onStreamStart);
  try {
    internal._handleMessage(JSON.stringify({
      type: 'message_stream_start',
      msg_id: 'ws-1',
      request_id: 'dc-1',
      turn_id: 'turn-1',
      source: 'reality',
    }));
    internal._handleMessage(JSON.stringify({
      type: 'channel_message',
      content: 'hi',
      msg_id: 'ws-1',
      request_id: 'dc-1',
      turn_id: 'turn-1',
      source: 'reality',
    }));
    internal._handleMessage(JSON.stringify({
      type: 'message_segments',
      content: 'hi',
      segments: [{ type: 'say', text: 'hi' }],
      msg_id: 'ws-1',
      turn_id: 'turn-1',
      source: 'reality',
    }));
    expect(onStreamStart).toHaveBeenCalledWith(expect.objectContaining({ msg_id: 'ws-1', request_id: 'dc-1', turn_id: 'turn-1' }));
    expect(onChannel).toHaveBeenCalledWith(expect.objectContaining({ msg_id: 'ws-1', request_id: 'dc-1', turn_id: 'turn-1' }));
    expect(onSegments).toHaveBeenCalledWith(expect.objectContaining({ msg_id: 'ws-1', turn_id: 'turn-1' }));
  } finally {
    off1();
    off2();
    off3();
  }
});
