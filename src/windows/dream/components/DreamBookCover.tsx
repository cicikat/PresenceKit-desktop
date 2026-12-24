import { useEffect, useState } from 'react';
import { dreamGetCapabilities, dreamListScenarios } from '../../../shared/api/dream';
import type { DreamEntryMode, DreamScenarioOption } from '../../../shared/api/dream-types';
import { useI18n } from '../../../shared/i18n';

import { CastMenu } from './DreamCasting';
import type { CastChoice } from '../../../shared/api/worldCast';

interface CoverProps {
  cast?: CastChoice;
  onCast: (choice?: CastChoice) => void;
  name: string;
  group: boolean;
  mode: DreamEntryMode;
  script: string;
  error: string | null;
  onMode: (next: DreamEntryMode) => void;
  onScript: (next: string) => void;
  onEnter: () => void;
}

export function DreamBookCover({ cast, onCast, name, group, mode, script, error, onMode, onScript, onEnter }: CoverProps) {
  const { t } = useI18n();
  const [rpg, setRpg] = useState<boolean | null>(null);
  const [stories, setStories] = useState<DreamScenarioOption[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (group) return;
    let alive = true;
    dreamGetCapabilities().then(cap => {
      if (alive) setRpg(cap.rpg?.available === true && !!cap.supported_modes?.includes('rpg'));
    }).catch(() => { if (alive) setRpg(false); });
    return () => { alive = false; };
  }, [group]);

  useEffect(() => {
    if (mode !== 'scenario' || group) return;
    let alive = true;
    dreamListScenarios().then(list => { if (alive) setStories(list); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [mode, group, attempt]);

  const chooseStory = !group && mode === 'scenario';
  const selected = stories?.find(item => item.id === script);
  const unavailable = !group && ((mode === 'rpg' && !rpg) || (chooseStory && !selected));
  return <div className="dream-cover">
    <div className="dream-cover__page">
      <div className="dream-cover__moon" aria-hidden="true" />
      <h1>{group ? t('v5.dream.ui.group') : <>{t('v5.dream.ui.entry')} <em>{name}</em></>}</h1>
      {!group && <div className="dream-cover__choices">
        <select aria-label={t('v5.dream.ui.choose')} value={mode}
          onChange={e => onMode(e.target.value as DreamEntryMode)}>
          <option value="sandbox">{t('v5.dream.ui.solo')}</option>
          <option value="scenario">{t('v5.dream.ui.scenario')}</option>
          <option value="mirror">{t('v5.dream.ui.mirror')}</option>
          {(rpg || mode === 'rpg') && <option value="rpg" disabled={!rpg}>{t('v5.dream.ui.rpg')}</option>}
        </select>
        {chooseStory && (failed ? <button type="button" onClick={() => {
          setFailed(false); setAttempt(n => n + 1);
        }}>{t('v5.dream.ui.retry')}</button> :
          <select aria-label={t('v5.dream.ui.pick')} value={selected?.id ?? ''} disabled={!stories?.length}
            onChange={e => onScript(e.target.value)}>
            <option value="" disabled>{!stories ? t('common.loading') : stories.length ? t('v5.dream.ui.pick') : t('v5.dream.ui.noScripts')}</option>
            {stories?.map(story => <option key={story.id} value={story.id}>{story.title}</option>)}
          </select>)}
      </div>}
      {!group && mode === 'sandbox' && <CastMenu choice={cast} change={onCast} name={name} />}
      {error && <div role="alert">{error}</div>}
      <button className="dream-cover__enter" type="button" disabled={unavailable} onClick={onEnter}>{t('v5.dream.ui.enter')}</button>
    </div>
  </div>;
}
