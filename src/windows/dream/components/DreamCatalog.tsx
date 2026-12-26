import { useEffect, useState } from 'react';
import { dreamGetCapabilities, dreamListScenarios } from '../../../shared/api/dream';
import type { DreamScenarioOption } from '../../../shared/api/dream-types';

export function useDreamCatalog(group: boolean, prefs: boolean, mode: string) {
  const [rpg, setRpg] = useState<boolean | null>(null);
  const [stories, setStories] = useState<DreamScenarioOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (group) return;
    let alive = true;
    dreamGetCapabilities().then(cap => {
      if (alive) setRpg(cap.rpg?.available === true && !!cap.supported_modes?.includes('rpg'));
    }).catch(() => { if (alive) setRpg(false); });
    return () => { alive = false; };
  }, [group, prefs, attempt]);
  useEffect(() => {
    if (group || (mode !== 'scenario' && mode !== 'rpg')) return;
    let alive = true;
    setStories(null);
    setFailed(false);
    dreamListScenarios().then(list => { if (alive) setStories(mode === 'rpg' ? list.filter(s => !s.graph_version) : list); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [group, mode, prefs, attempt]);
  return { stories, rpg, failed, refresh: () => retry(n => n + 1) };
}

export type DreamCatalog = ReturnType<typeof useDreamCatalog>;

export function StoryPicker({ catalog, script, change, disabled }: {
  catalog: DreamCatalog; script: string; change: (id: string) => void; disabled?: boolean;
}) {
  const { stories, failed, refresh } = catalog;
  const selected = stories?.find(s => s.id === script);
  if (failed) return <button type="button" onClick={refresh}>剧本加载失败，重试</button>;
  return <>
    <select className="dream-prefs__text-input" aria-label="选择剧本" disabled={disabled || !stories?.length}
      value={selected?.id ?? ''} onChange={e => change(e.target.value)}>
      <option value="" disabled>{!stories ? '正在读取剧本…' : !stories.length ? '暂无剧本'
        : script ? '原剧本已不可用，请重新选择' : '选择剧本'}</option>
      {stories?.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
    </select>
    {stories && !selected && <button type="button" onClick={refresh}>刷新剧本</button>}
  </>;
}
