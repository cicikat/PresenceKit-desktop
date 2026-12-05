import { usePresenterSnapshot } from '../../../shared/design-mod/presenters/react';
import type { SidebarPresenters } from '../../../shared/design-mod/presenters';
import { useI18n } from '../../../shared/i18n';
import { loadPrivateMemories } from '../../../shared/api/privateSpace';
import { usePrivateSpaceRead } from '../../../shared/api/usePrivateSpaceRead';
import { diaryNote } from '../privateData';
import { PrivateCover } from './PrivateCover';
import { MemorySummaries } from './MemorySummaries';

export function MemoriesSection({ presenters, characterAvatarDataUrl }: { presenters: SidebarPresenters; characterAvatarDataUrl: string | null }) {
  const { t } = useI18n();
  const diary = usePresenterSnapshot(presenters.diary, 'official.private.memories.diary');
  const memories = usePrivateSpaceRead(loadPrivateMemories);
  const note = diaryNote(diary.entries);
  const today = new Date().toLocaleDateString();
  const todayCount = memories.data?.filter(item => new Date(item.at).toLocaleDateString() === today).length;
  return <div className="private-memories">
    <PrivateCover characterAvatarDataUrl={characterAvatarDataUrl} />
    <div className="private-memories-grid">
      <MemorySummaries read={memories} />
      <aside className="private-memory-aside">
        <section className="private-memory-note">
          <small>{t('private.note.kicker')}</small>
          <h3>{t('private.note.title')}</h3>
          <p>{note ?? t('v5.private.note.empty')}</p>
        </section>
        <div className="private-memory-stats">
          <div className="private-memory-card"><strong>{todayCount ?? '—'}</strong><span>{t('private.memories.today')}</span></div>
          <div className="private-memory-card"><strong>{diary.loading ? '—' : diary.entries.length}</strong><span>{t('private.memories.diaries')}</span></div>
        </div>
      </aside>
    </div>
  </div>;
}
