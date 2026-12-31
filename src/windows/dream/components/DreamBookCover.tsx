import { dreamHomeMessages } from '../../../shared/i18n/dreamHomeMessages';
import { LongHome } from './LongHome';
import { DreamHome, type HomeLinks } from './DreamHome';
import { useState } from 'react';
import { DreamImprov } from './DreamImprov';
import { improvMessages } from '../../../shared/i18n/improvMessages';
import { PartyWizard, RuleNote } from './DreamParty';
import { EndingShelf } from './DreamGallery';
import type { Gallery } from '../../../shared/api/dreamGallery';
import { StoryPicker, type DreamCatalog } from './DreamCatalog';
import type { DreamEntryMode, RpgParty } from '../../../shared/api/dream-types';
import { useI18n } from '../../../shared/i18n';

import { CastMenu } from './DreamCasting';
import type { CastChoice } from '../../../shared/api/worldCast';

interface CoverProps {
  onHome: (choice:CastChoice)=>void;
  prefsOpen: boolean;
  links: HomeLinks;
  catalog: DreamCatalog;
  gallery?: Gallery;
  cast?: CastChoice;
  onCast: (choice?: CastChoice) => void;
  name: string;
  group: boolean;
  mode: DreamEntryMode;
  script: string;
  error: string | null;
  onMode: (next: DreamEntryMode) => void;
  onScript: (next: string) => void;
  onEnter: (party?: RpgParty, improvId?: string) => void;
}

export function DreamBookCover({ onHome, prefsOpen, links, gallery, catalog, cast, onCast, name, group, mode, script, error, onMode, onScript, onEnter }: CoverProps) {
  const { t, language } = useI18n();
  const [extras,setExtras] = useState(false);
  const copy = dreamHomeMessages[language];
  const [improv, setImprov] = useState(false);
  const { rpg, stories } = catalog;
  const chooseStory = !group && (mode === 'scenario' || mode === 'rpg');
  const unavailable = chooseStory && ((mode === 'rpg' && (!rpg || stories?.some(s => s.id === script && s.graph_version === 1))) || !stories?.some(s => s.id === script));
  const story = !group && mode === 'rpg' && rpg ? stories?.find(s => s.id === script) : undefined;
  const points = story?.rpg_points;
  const rules = story?.rpg_rules;
  const blocked = rules === 'unsupported' || (!!rules && points === undefined);
  return <div className="dream-cover">
    <div className="dream-cover__page">
      <div className="dream-cover__moon" aria-hidden="true" />
      <h1>{group ? t('v5.dream.ui.group') : <>{t('v5.dream.ui.entry')} <em>{name}</em></>}</h1>
      {!group && rpg && mode === 'rpg' && improv ?
        <DreamImprov name={name} enter={onEnter} back={() => setImprov(false)}/> : <>
      {!group && <div className="dream-cover__choices">
        <select aria-label={t('v5.dream.ui.choose')} value={mode === 'rpg' && !rpg ? '' : mode}
          onChange={e => onMode(e.target.value as DreamEntryMode)}>
          {mode === 'rpg' && !rpg && <option disabled value="">{rpg === null ? '正在检查…' : '服务端不支持跑团，请切换模式'}</option>}
          <option value="sandbox">{t('v5.dream.ui.solo')}</option>
          <option value="scenario">{t('v5.dream.ui.scenario')}</option>
          <option value="mirror">{t('v5.dream.ui.mirror')}</option>
          {rpg && <option value="rpg" disabled={!rpg}>{t('v5.dream.ui.rpg')}</option>}
        </select>
        {chooseStory && <StoryPicker catalog={catalog} script={script} change={onScript} />}
      </div>}
      {!group && mode === 'sandbox' && !prefsOpen && <CastMenu choice={cast} change={onCast} name={name} />}
      {!group && mode === 'scenario' && stories?.some(s => s.id === script && s.graph_version === 1) &&
        gallery && <EndingShelf key={script} gallery={gallery} />}
      {!group && <p className="dream-cover__hint">{copy[mode]}</p>}
      {error && <div role="alert">{error}</div>}
      {!group && rpg && mode === 'rpg' &&
        <button type="button" onClick={() => setImprov(true)}>{improvMessages[language].open}</button>}
      {blocked && <RuleNote rules="unsupported"/>}
      {!blocked && points !== undefined ?
        <PartyWizard key={JSON.stringify([script, points, rules])} points={points} rules={rules} name={name} onEnter={onEnter}/> :
        <button className="dream-cover__enter" type="button" disabled={unavailable || blocked} onClick={() => onEnter()}>{t('v5.dream.ui.enter')}</button>}
      {!group && <details className="dream-extras" onToggle={e=>setExtras(e.currentTarget.open)}>
        <summary>{copy.more}</summary>
        {extras && <>
          <DreamHome links={links}/>
          {mode === 'sandbox' && !prefsOpen && <>
            <p className="dream-cover__hint">{copy.residence}</p>
            <LongHome enter={onHome}/>
          </>}
        </>}
      </details>}
      </>}
    </div>
  </div>;
}
