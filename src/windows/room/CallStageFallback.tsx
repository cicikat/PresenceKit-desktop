import { useEffect, useState, useSyncExternalStore } from 'react';
import { getActiveCharacterInfo, subscribeActiveCharacter } from '../../shared/activeCharacter';
import { getCharacterAvatar } from '../../shared/api/backend';
import { useI18n } from '../../shared/i18n';
import { ActiveCharacterAvatar } from '../../shared/ui/CharacterAvatar';

function activeId() { return getActiveCharacterInfo().id; }

export function CallStageFallback({ retry }: { retry: () => void }) {
  const { t } = useI18n();
  const id = useSyncExternalStore(subscribeActiveCharacter, activeId, activeId);
  const [portrait, setPortrait] = useState<{ id: string; dataUrl: string | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void getCharacterAvatar(id).then(dataUrl => {
      if (alive) setPortrait({ id, dataUrl });
    }).catch(() => { if (alive) setPortrait(null); });
    return () => { alive = false; };
  }, [id]);

  return <div className="call-room__fallback">
    <ActiveCharacterAvatar size={96} dataUrl={id && portrait?.id === id ? portrait.dataUrl : null} />
    <button type="button" onClick={retry}>{t('room.call.retryStage')}</button>
  </div>;
}
