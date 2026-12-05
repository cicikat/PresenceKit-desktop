import { usePresenterSnapshot } from '../../../shared/design-mod/presenters/react';
import type { GardenPresenter } from '../../../shared/design-mod/presenters/types';
import { useI18n } from '../../../shared/i18n';
import { chatThemeFontSize } from '../../../shared/chatAppearance';

const FLOWER_COLOR: Record<string, string> = {
  calm: 'var(--flower-calm)',
  bright: 'var(--flower-bright)',
  low: 'var(--flower-low)',
  yandere: 'var(--flower-yandere)',
  adrift: 'var(--flower-adrift)',
};

/** 陪伴花园（私密空间版）：消费现有 garden presenter（GET /garden/state，只读）。
 * 上半是 v5 全画幅花园场景（用真实 slot 数据点缀），下半是五个情绪花圃卡片。 */
export function GardenScene({ presenter }: { presenter: GardenPresenter }) {
  const { t } = useI18n();
  const snapshot = usePresenterSnapshot(presenter, 'official.private.garden');
  const data = snapshot.garden;

  if (snapshot.loading && !data) {
    return <div className="serif" style={{ fontSize: chatThemeFontSize(13), color: 'var(--ink-3)', fontStyle: 'italic', padding: 24 }}>{t('common.loading')}…</div>;
  }
  if (snapshot.error && !data) {
    return (
      <div style={{ padding: 24, display: 'grid', gap: 12, justifyItems: 'start' }}>
        <span style={{ fontSize: chatThemeFontSize(13), color: 'var(--ink-2)' }}>{snapshot.error}</span>
        <button type="button" onClick={presenter.commands.refresh} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid var(--paper-edge)', background: 'var(--paper-2)', color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('common.retry')}</button>
      </div>
    );
  }

  const slots = data?.slots ?? [];
  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 14 }}>
        <h3 className="serif" style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>{t('v5.private.section.garden')}</h3>
        <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
          {t('v5.private.garden.harvest')} {data?.harvest_count ?? 0} · {t('v5.private.garden.vase')} {data?.vase_count ?? 0}
        </span>
        <div style={{ flex: 1 }} />
        <button type="button" onClick={presenter.commands.refresh} aria-label={t('common.refresh')} style={{ width: 26, height: 26, borderRadius: 7, background: 'transparent', border: '1px solid var(--paper-edge)', color: 'var(--ink-2)', cursor: 'pointer', fontSize: 13, lineHeight: 1 }}>↻</button>
      </div>
      <p className="serif" style={{ fontSize: 12.5, color: 'var(--ink-2)', fontStyle: 'italic', lineHeight: 1.7, margin: '0 0 14px' }}>{t('v5.private.garden.summary')}</p>

      <div aria-hidden="true" style={{
        position: 'relative', height: 190, borderRadius: 14, overflow: 'hidden', marginBottom: 14,
        background: 'linear-gradient(180deg, #b9cdb4 0%, #8fae8d 45%, #5d7d5f 78%, #47634b 100%)',
        border: '1px solid var(--paper-edge)',
      }}>
        <div style={{ position: 'absolute', left: 18, bottom: 14, color: '#f2f5ec', fontFamily: 'var(--font-serif)', fontSize: 15, fontWeight: 600, textShadow: '0 1px 8px rgba(30,45,32,0.45)' }}>
          {t('v5.private.section.garden')}
        </div>
        <div style={{ position: 'absolute', right: 18, bottom: 14, display: 'flex', gap: 14, alignItems: 'flex-end' }}>
          {slots.map(slot => {
            const color = FLOWER_COLOR[slot.slot_key] ?? 'var(--flower-default)';
            const height = slot.stage === 'bloom' ? 44 : slot.stage === 'budding' ? 32 : slot.stage === 'sprout' ? 20 : 10;
            return (
              <span key={slot.slot_key} title={slot.name} style={{ display: 'grid', justifyItems: 'center', gap: 2 }}>
                <span style={{ width: slot.stage === 'bloom' ? 15 : 10, height: slot.stage === 'bloom' ? 15 : 10, borderRadius: '50%', background: color, boxShadow: '0 0 10px rgba(255,255,255,0.35)' }} />
                <span style={{ width: 2, height, background: '#2f4a33', borderRadius: 2 }} />
              </span>
            );
          })}
        </div>
      </div>

      {slots.length === 0 ? (
        <div className="serif" style={{ fontSize: chatThemeFontSize(14), color: 'var(--ink-3)', fontStyle: 'italic', padding: '8px 4px' }}>{t('v5.private.garden.empty')}</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
          {slots.map(slot => {
            const color = FLOWER_COLOR[slot.slot_key] ?? 'var(--flower-default)';
            const pct = Math.max(0, Math.min(1, slot.stage_progress)) * 100;
            return (
              <div key={slot.slot_key} style={{ background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 10, padding: '13px 15px' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                  <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: '50%', background: color, alignSelf: 'center' }} />
                  <span className="serif" style={{ fontSize: 15, fontWeight: 600 }}>{slot.name}</span>
                  <span className="serif" style={{ fontSize: 12, color: 'var(--ink-3)', fontStyle: 'italic' }}>· {slot.en_name}</span>
                  {slot.stage === 'bloom' && <span style={{ fontSize: 10.5, color: 'var(--forest-3)', background: 'var(--green-soft)', borderRadius: 999, padding: '1px 8px' }}>{t('v5.private.garden.bloom')}</span>}
                </div>
                <div style={{ height: 6, background: 'var(--paper-3)', border: '1px solid var(--paper-edge)', borderRadius: 3, overflow: 'hidden', marginTop: 10 }}>
                  <div style={{ height: '100%', width: `${pct}%`, background: color, transition: 'width 0.5s ease' }} />
                </div>
                <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2, marginTop: 5 }}>{slot.slot_key.toUpperCase()} · {slot.stage.toUpperCase()}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
