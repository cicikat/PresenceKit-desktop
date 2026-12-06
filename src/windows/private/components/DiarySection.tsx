import { usePresenterSnapshot } from '../../../shared/design-mod/presenters/react';
import type { DiaryPresenter } from '../../../shared/design-mod/presenters/types';
import { useI18n } from '../../../shared/i18n';
import { chatThemeFontSize } from '../../../shared/chatAppearance';
import { stripMarkdownSyntax } from '../../../shared/chat/chatDisplay';

/** 私人日记（私密空间版）：消费现有 diary presenter（/diary/list），
 * 信纸式浅色阅读列表；点击仍走既有 commands.openEntry 打开独立日记详情窗。 */
export function DiarySection({ presenter }: { presenter: DiaryPresenter }) {
  const { t } = useI18n();
  const snapshot = usePresenterSnapshot(presenter, 'official.private.diary');
  const { entries } = snapshot;

  if (snapshot.loading && entries.length === 0) {
    return <div className="serif" style={{ fontSize: chatThemeFontSize(13), color: 'var(--ink-3)', fontStyle: 'italic', padding: 24 }}>{t('common.loading')}…</div>;
  }
  if (snapshot.error && entries.length === 0) {
    return (
      <div style={{ padding: 24, display: 'grid', gap: 12, justifyItems: 'start' }}>
        <span style={{ fontSize: chatThemeFontSize(13), color: 'var(--ink-2)' }}>{snapshot.error}</span>
        <button type="button" onClick={presenter.commands.refresh} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid var(--paper-edge)', background: 'var(--paper-2)', color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('common.retry')}</button>
      </div>
    );
  }

  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 14 }}>
        <h3 className="serif" style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>{t('v5.private.section.diary')}</h3>
        <span className="mono" style={{ fontSize: 10, color: 'var(--ink-3)', letterSpacing: 1.2 }}>{entries.length} {t('v5.private.diary.entries')}</span>
        <div style={{ flex: 1 }} />
        <button type="button" onClick={presenter.commands.refresh} aria-label={t('common.refresh')} style={{ width: 26, height: 26, borderRadius: 7, background: 'transparent', border: '1px solid var(--paper-edge)', color: 'var(--ink-2)', cursor: 'pointer', fontSize: 13, lineHeight: 1 }}>↻</button>
      </div>
      {entries.length === 0 ? (
        <div className="serif" style={{ fontSize: chatThemeFontSize(14), color: 'var(--ink-3)', fontStyle: 'italic', padding: '18px 4px' }}>{t('v5.private.diary.empty')}</div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {entries.map(item => (
            <button key={item.date} type="button" onClick={() => { void presenter.commands.openEntry(item.date); }}
              style={{
                textAlign: 'left', padding: '14px 16px', cursor: 'pointer', fontFamily: 'inherit',
                background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 10, color: 'var(--ink)',
                boxShadow: '0 1px 3px rgba(53,58,54,0.05)',
              }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
                <span className="mono" style={{ fontSize: 10, color: 'var(--ink-3)', letterSpacing: 1.2 }}>{item.date}</span>
                {item.emotion !== null && (
                  <span style={{ fontSize: 10.5, color: 'var(--forest-3)', border: '1px solid var(--paper-edge)', borderRadius: 999, padding: '1px 8px', background: 'var(--green-soft)' }}>{item.emotion}</span>
                )}
              </div>
              <div className="serif" style={{ fontSize: 15.5, fontWeight: 600, marginBottom: 4 }}>{item.title}</div>
              <div className="serif" style={{ fontSize: 12.5, color: 'var(--ink-2)', fontStyle: 'italic', lineHeight: 1.7 }}>
                {stripMarkdownSyntax(item.feeling || '') || t('diary.noFeeling')}
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
