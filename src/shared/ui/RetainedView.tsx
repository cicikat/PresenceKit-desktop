import { LoadingSurface } from '../window/LoadingSurface';
import { createContext, startTransition, useContext, useEffect, useState, type ReactNode } from 'react';
const ViewActive = createContext(true);
export const useViewActive = () => useContext(ViewActive);

/** Mount on first visit; preserve local UI state without polling hidden pages. */
export function RetainedView({ active, paused = false, children }: { active: boolean; paused?: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(false);
  useEffect(() => {
    if (active && !visited) startTransition(() => setVisited(true));
  }, [active, visited]);
  if (!active && !visited) return null;
  return <ViewActive.Provider value={active && !paused}>
    <div hidden={!active} style={{ display: active ? 'flex' : 'none', flex: 1, flexDirection: 'column', minWidth: 0, minHeight: 0, height: '100%' }}>{visited ? children : <LoadingSurface />}</div>
  </ViewActive.Provider>;
}
