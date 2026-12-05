import { usePresenterSnapshot } from '../../../shared/design-mod/presenters/react';
import type { StatusPresenter } from '../../../shared/design-mod/presenters/types';
import { useI18n } from '../../../shared/i18n';

/** 生活与纪念日：纪念日/生活记录暂无桌面接口 → 诚实空态（不编造日期）。
 * 状态只保留用户确实需要感知的轻提示（心绪 / 正在做 / 陪伴状态），
 * 不把旧 SubStatus 的 telemetry 数值墙搬进来。 */
export function LifeSection({ presenter }: { presenter: StatusPresenter }) {
  const { t } = useI18n();
  const snapshot = usePresenterSnapshot(presenter, 'official.private.life');

  const rows: Array<{ label: string; value: string }> = [
    { label: t('v5.private.status.mood'), value: snapshot.mood.label || snapshot.mood.id },
    { label: t('v5.private.status.activity'), value: snapshot.activity?.text || '—' },
    { label: t('v5.private.status.presence'), value: snapshot.presence.id },
  ];

  return (
    <section>
      <h3 className="serif" style={{ fontSize: 18, fontWeight: 600, margin: '0 0 14px' }}>{t('v5.private.section.life')}</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10, marginBottom: 14 }}>
        {rows.map(row => (
          <div key={row.label} style={{ background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 10, padding: '13px 15px' }}>
            <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2, marginBottom: 5 }}>{row.label}</div>
            <div className="serif" style={{ fontSize: 15, fontWeight: 600 }}>{row.value}</div>
          </div>
        ))}
      </div>
      <div style={{ background: 'var(--paper-2)', border: '1px dashed var(--paper-edge)', borderRadius: 10, padding: 18 }}>
        <div className="serif" style={{ fontSize: 14, color: 'var(--ink-2)', fontStyle: 'italic' }}>{t('v5.private.life.empty')}</div>
        <div style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.7, marginTop: 6 }}>{t('v5.private.life.hint')}</div>
      </div>
    </section>
  );
}
