import { usePresenterSnapshot } from '../../../shared/design-mod/presenters/react';
import type { SidebarPresenters } from '../../../shared/design-mod/presenters';
import { useI18n } from '../../../shared/i18n';
import { getActiveCharacterName } from '../../../shared/activeCharacter';
import { buildMemoryItems, latestDiaryFeeling } from '../privateData';

/** 共同记忆墙：只汇总已有真实数据源（日记列表 + 动向时间线 + 花园计数）。
 * 没有纪念日/生活记录台账接口，所以这里不出现任何编造的日期卡片。 */
export function MemoriesSection({ presenters, characterAvatarDataUrl }: { presenters: SidebarPresenters; characterAvatarDataUrl: string | null }) {
  const { t } = useI18n();
  const diary = usePresenterSnapshot(presenters.diary, 'official.private.memories.diary');
  const garden = usePresenterSnapshot(presenters.garden, 'official.private.memories.garden');
  const flow = usePresenterSnapshot(presenters.flow, 'official.private.memories.flow');
  const items = buildMemoryItems(diary.entries, flow.timeline);
  const note = latestDiaryFeeling(diary.entries);
  const characterName = getActiveCharacterName();

  return (
    <div>
      <div style={{
        borderRadius: 14, padding: '22px 24px', color: '#eef2e9',
        background: 'linear-gradient(120deg, #26392d, #3c5a44 55%, #6f8672)',
        display: 'flex', alignItems: 'center', gap: 16,
      }}>
        <span aria-hidden="true" style={{
          width: 56, height: 56, borderRadius: '50%', flexShrink: 0,
          border: '2px solid #d9e0d0', overflow: 'hidden',
          background: characterAvatarDataUrl ? undefined : '#e7e9dd',
          backgroundImage: characterAvatarDataUrl ? `url("${characterAvatarDataUrl}")` : undefined,
          backgroundSize: 'cover', backgroundPosition: 'center',
          color: '#293b2f', display: 'grid', placeItems: 'center',
          fontFamily: 'var(--font-serif)', fontWeight: 600, fontSize: 22,
        }}>{characterAvatarDataUrl ? '' : (Array.from(characterName)[0] ?? '')}</span>
        <div style={{ minWidth: 0 }}>
          <div className="mono" style={{ fontSize: 9.5, letterSpacing: 1.4, color: '#c8d6c4' }}>{t('v5.private.kicker')}</div>
          <h2 className="serif" style={{ fontSize: 23, fontWeight: 600, margin: '4px 0 0' }}>{characterName}</h2>
          <p style={{ fontSize: 12, color: '#d2ddd0', margin: '6px 0 0' }}>{t('v5.private.description')}</p>
        </div>
      </div>

      <div className="v5-private-grid" style={{ display: 'grid', gridTemplateColumns: '1.25fr 0.9fr', gap: 14, marginTop: 18 }}>
        <section style={{ background: 'var(--paper-2)', border: '1px solid var(--paper-edge)', borderRadius: 10, padding: 16 }}>
          <h3 className="serif" style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t('v5.private.memories.title')}</h3>
          {items.length === 0 ? (
            <div className="serif" style={{ fontSize: 13, color: 'var(--ink-3)', fontStyle: 'italic', padding: '14px 0 4px' }}>{t('v5.private.memories.empty')}</div>
          ) : items.map(item => (
            <div key={item.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--paper-edge)' }}>
              <strong style={{ fontSize: 13, color: 'var(--ink)' }}>{item.title}</strong>
              {item.excerpt && <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 3, lineHeight: 1.6 }}>{item.excerpt}</div>}
              <small style={{ display: 'block', color: 'var(--ink-3)', fontSize: 11, marginTop: 4 }}>
                {item.source === 'diary' ? t('v5.private.memories.fromDiary') : t('v5.private.memories.fromFlow')}
              </small>
            </div>
          ))}
        </section>

        <div>
          <section style={{ background: 'var(--copper-soft)', border: '1px solid var(--paper-edge)', borderRadius: 10, padding: 16 }}>
            <div className="mono" style={{ fontSize: 9, letterSpacing: 1.2, color: 'var(--ink-3)' }}>{t('v5.private.note.title').toUpperCase()}</div>
            <h3 className="serif" style={{ fontSize: 15, fontWeight: 600, margin: '4px 0 0' }}>{t('v5.private.note.title')}</h3>
            <p className="serif" style={{ fontSize: 13, lineHeight: 1.85, color: 'var(--ink-2)', fontStyle: 'italic', margin: '9px 0 0' }}>
              {note ?? t('v5.private.note.empty')}
            </p>
          </section>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
            <div style={{ background: 'var(--paper-2)', border: '1px solid var(--paper-edge)', borderRadius: 10, padding: 14 }}>
              <strong className="serif" style={{ fontSize: 19, fontWeight: 600, display: 'block' }}>{diary.entries.length}</strong>
              <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>{t('v5.private.stats.diary')}</span>
            </div>
            <div style={{ background: 'var(--paper-2)', border: '1px solid var(--paper-edge)', borderRadius: 10, padding: 14 }}>
              <strong className="serif" style={{ fontSize: 19, fontWeight: 600, display: 'block' }}>{garden.garden?.harvest_count ?? 0} / {garden.garden?.vase_count ?? 0}</strong>
              <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>{t('v5.private.stats.harvest')} · {t('v5.private.stats.vase')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
