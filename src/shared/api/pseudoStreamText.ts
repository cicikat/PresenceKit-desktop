import { wsClient } from './ws';

/**
 * HTTP supplies the final reply. While waiting, Dream can stream model output
 * and other activities can replay text using the same WS frame contract.
 * Solo Dream binds frames to the client-supplied message ID when available.
 *
 * These frames carry `char_id` but never `round_id` (Stage group frames always
 * carry `round_id`; 1v1 owner frames carry no `char_id` at all) — that combination
 * is what tells "this HTTP call's animation" apart from Stage/1v1 traffic sharing
 * the same WS connection. Call disarm() once the awaited HTTP response settles
 * (success or error) so frames from unrelated activity can't leak into a later call.
 */
export function armHttpPseudoStream(onDelta: (delta: string) => void, dreamCharacter?: string, expectedId?: string): () => void {
  let matchedMsgId: string | null = null;
  let disarmed = false;

  const unsubStart = wsClient.on('message_stream_start', ({ msg_id, char_id, round_id, domain }) => {
    if (disarmed || matchedMsgId !== null || (expectedId && expectedId !== msg_id)) return;
    if (!char_id || round_id || !msg_id) return;
    if (dreamCharacter !== undefined && (char_id !== dreamCharacter || domain === 'reality')) return;
    matchedMsgId = msg_id;
  });
  const unsubDelta = wsClient.on('message_stream_delta', ({ msg_id, delta, domain, char_id, round_id }) => {
    if (disarmed || !matchedMsgId || msg_id !== matchedMsgId) return;
    if (dreamCharacter !== undefined && (domain === 'reality' || round_id ||
        (char_id !== undefined && char_id !== dreamCharacter))) return;
    onDelta(delta);
  });

  return () => {
    disarmed = true;
    unsubStart();
    unsubDelta();
  };
}
