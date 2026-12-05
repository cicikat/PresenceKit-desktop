import { useCallback, useEffect, useState } from 'react';
import { getActiveCharacterInfo, subscribeActiveCharacter } from '../activeCharacter';
import { onClientConfigChange } from './config';
import { wsClient } from './ws';

/** Visible, read-only projections. In-flight responses cannot cross identity/config generations. */
export function usePrivateSpaceRead<T>(load: () => Promise<T>, interval = 60_000) {
  const [generation, setGeneration] = useState(0);
  const [snapshot, setSnapshot] = useState<{ data: T | null; loading: boolean; error: boolean }>({ data: null, loading: true, error: false });
  const refresh = useCallback(() => setGeneration(value => value + 1), []);
  useEffect(() => {
    let character = getActiveCharacterInfo().id;
    const offCharacter = subscribeActiveCharacter(info => { if (info.id !== character) { character = info.id; setSnapshot({ data: null, loading: true, error: false }); refresh(); } });
    const offConfig = onClientConfigChange(() => { setSnapshot({ data: null, loading: true, error: false }); refresh(); });
    const offWs = wsClient.on('state', state => { if (state === 'connected') refresh(); });
    return () => { offCharacter(); offConfig(); offWs(); };
  }, [refresh]);
  useEffect(() => {
    let disposed = false, reading = false;
    const read = async () => {
      if (reading || document.hidden) return;
      reading = true;
      try { const data = await load(); if (!disposed) setSnapshot({ data, loading: false, error: false }); }
      catch { if (!disposed) setSnapshot(previous => ({ ...previous, loading: false, error: true })); }
      finally { reading = false; }
    };
    void read();
    const timer = window.setInterval(() => void read(), interval);
    const onVisible = () => { if (!document.hidden) void read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { disposed = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [generation, interval, load]);
  return { ...snapshot, refresh };
}
