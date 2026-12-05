import { useEffect, useState } from 'react';
import { getActiveCharacterName, subscribeActiveCharacter } from '../../../shared/activeCharacter';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../../../shared/ui/UIKit';
import { BreathingAvatar } from './ChatAvatar';

export function ChatHeader({ engine, hue, dataUrl, state, onOpenRoom, onOpenPrefs }: any) {
  const { t } = useI18n();
  const [name, setName] = useState(() => getActiveCharacterName());
  useEffect(() => subscribeActiveCharacter(() => setName(getActiveCharacterName())), []);
  return <>
    <BreathingAvatar engine={engine} hue={hue} size={36} dataUrl={dataUrl} />
    <div className="everyday-chat-person">
      <h1>{name}</h1>
      <div className="everyday-chat-status"><span aria-hidden="true" />
        {t(state.presence === 'active' ? 'v5.chat.here' : state.presence === 'idle' ? 'v5.chat.quiet' : 'v5.chat.away')}
      </div>
    </div>
    <div className="everyday-chat-actions">
      <button type="button" onClick={onOpenRoom} aria-label={t('v5.chat.call')} title={t('v5.chat.call')}><Icon name="video" size={17} /><span>{t('v5.chat.call')}</span></button>
      <button type="button" onClick={onOpenPrefs} aria-label={t('v5.nav.settings')} title={t('v5.nav.settings')}><Icon name="settings" size={17} /></button>
    </div>
  </>;
}
