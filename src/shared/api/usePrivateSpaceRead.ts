import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { getActiveCharacterInfo, subscribeActiveCharacter } from '../activeCharacter';
import { onClientConfigChange } from './config';
import { onAuthInvalidChange } from './authGate';
import { wsClient } from './ws';
import { ReadCache } from './readCache';
import { useViewActive } from '../ui/RetainedView';

// Only the two official private-space readers own entries; nothing is written to disk.
const readers = new Map<() => Promise<unknown>, ReadCache<unknown>>();
const invalidate = () => readers.forEach(reader => reader.invalidate());
let character = getActiveCharacterInfo().id;
subscribeActiveCharacter(info => { if (info.id !== character) { character = info.id; invalidate(); } });
onClientConfigChange(invalidate);
onAuthInvalidChange(invalidate);

/** Session-local, deduplicated reads. Existing data renders while a stale read refreshes. */
export function usePrivateSpaceRead<T>(load: () => Promise<T>, interval = 60_000) {
  const active = useViewActive();
  const reader = useMemo(() => {
    if (!readers.has(load)) readers.set(load, new ReadCache<T>());
    return readers.get(load) as ReadCache<T>;
  }, [load]);
  const snapshot = useSyncExternalStore(reader.subscribe, reader.get);
  const refresh = useCallback(() => { void reader.read(load, interval, true); }, [reader, load, interval]);
  useEffect(() => {
    if (!active) return;
    const read = () => { if (!document.hidden) void reader.read(load, interval); };
    read();
    const timer = window.setInterval(read, interval);
    const onVisible = () => { if (!document.hidden) read(); };
    const offWs = wsClient.on('state', state => { if (state === 'connected' && !document.hidden) refresh(); });
    const offCharacter = subscribeActiveCharacter(read);
    const offConfig = onClientConfigChange(read);
    const offAuth = onAuthInvalidChange(invalid => { if (!invalid) read(); });
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); offWs(); offCharacter(); offConfig(); offAuth(); document.removeEventListener('visibilitychange', onVisible); };
  }, [active, reader, load, interval, refresh]);
  return { ...snapshot, refresh };
}
