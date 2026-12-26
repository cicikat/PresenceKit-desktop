import { expect, it, vi } from 'vitest';
import { armHttpPseudoStream } from '../../shared/api/pseudoStreamText';

const listeners = vi.hoisted(() => new Map<string,(data:unknown)=>void>());
vi.mock('../../shared/api/ws', () => ({wsClient:{
  on(event:string, listener:(data:unknown)=>void) {
    listeners.set(event,listener);
    return () => listeners.delete(event);
  },
}}));

it('ignores other actors, reality traffic, and queued callbacks after exit', () => {
  const receive = vi.fn();
  const release = armHttpPseudoStream(receive, 'lead');
  const start = listeners.get('message_stream_start')!;
  const delta = listeners.get('message_stream_delta')!;
  start({msg_id:'other',char_id:'guest'});
  delta({msg_id:'other',delta:'private'});
  start({msg_id:'outside',char_id:'lead',domain:'reality'});
  delta({msg_id:'outside',delta:'unrelated'});
  start({msg_id:'story',char_id:'lead'});
  delta({msg_id:'story',delta:'first'});
  release();
  delta({msg_id:'story',delta:'late'});
  expect(receive.mock.calls).toEqual([['first']]);
  expect(listeners.size).toBe(0);
});
