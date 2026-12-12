import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChatDeliveryAcceptance } from '../chatDeliveryAcceptance';
import type { ChatResponse } from '../../../shared/api/types';
import type { ChatMsg } from '../chatPanelUtils';

export function useChatDeliveryAcceptance(
  messages: readonly ChatMsg[],
  mounted: RefObject<boolean>,
  hidden: RefObject<Set<string>>,
  stopped: RefObject<Set<string>>,
  replaced: RefObject<Map<string, string>>,
) {
  const [acceptance] = useState(() => new ChatDeliveryAcceptance());
  const committed = useRef<readonly ChatMsg[]>([]);
  const cancelled = useCallback((requestId: string) =>
    !mounted.current || stopped.current.has(requestId) || replaced.current.has(requestId),
  [mounted, stopped, replaced]);
  const flush = useCallback(() => acceptance.flush(
    () => committed.current,
    (turnId, requestId) => hidden.current.has(turnId) || cancelled(requestId),
  ), [acceptance, cancelled, hidden]);

  useEffect(() => {
    committed.current = messages;
    flush();
  }, [messages, flush]);
  useEffect(() => () => { committed.current = []; acceptance.clear(); }, [acceptance]);

  return useCallback((response: ChatResponse, requestId: string) => {
    acceptance.track(response, requestId, cancelled);
    // HTTP may arrive after the canonical WebSocket row is already committed.
    flush();
  }, [acceptance, cancelled, flush]);
}
