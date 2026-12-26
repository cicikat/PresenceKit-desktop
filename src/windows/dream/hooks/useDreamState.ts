import { useCallback, useEffect, useRef, useState } from 'react';
import { dreamGetState, dreamGroupGetState } from '../../../shared/api/dream';
import type { DreamState, DreamEnterResponse } from '../../../shared/api/dream-types';
import { usePollingBackoff } from '../../../shared/api/backoffPoll';

export function useDreamState(mode: 'single' | 'group' = 'single', groupId: string | null = null) {
  const [dreamState, setDreamState] = useState<DreamState | null>(null);
  const sequence = useRef(0);
  const writing = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; sequence.current++; };
  }, []);

  const fetcher = useCallback(async () => {
    if (writing.current) return;
    const read = ++sequence.current;
    try {
      const next = mode === 'group' && groupId ? await dreamGroupGetState(groupId) : await dreamGetState();
      if (!next?.status) throw new Error('dream_state_unavailable');
      if (read === sequence.current) setDreamState(next);
    } catch (error) {
      if (read === sequence.current) throw error;
    }
  }, [groupId, mode]);

  const { error, retryNow } = usePollingBackoff(fetcher, { baseIntervalMs: 8_000 });

  // Invalidate reads at the write boundary, not only after the next poll starts.
  const beginWrite = () => { writing.current = true; sequence.current++; };
  const endWrite = () => {
    writing.current = false;
    if (alive.current) retryNow();
  };
  const entered = (ack: DreamEnterResponse) => {
    setDreamState(previous => previous && ack.dream_id ? {
      ...previous, scenario: undefined, scene_card: ack.scene_card, status: 'DREAM_ACTIVE', dream_id: ack.dream_id, dream_mode: ack.dream_mode,
      active: true, dream_state: 'dreaming', blocks_chat: true,
    } : null);
  };
  const resumed = useCallback((id: string) => {
    setDreamState(prev => prev?.dream_id === id ? { ...prev, status: 'DREAM_ACTIVE' } : prev);
  }, []);
  return { dreamState, stateError: error?.message ?? null, refresh: retryNow,
    beginWrite, endWrite, entered, resumed, alive };
}
