/* SubFlow — v5「今天的动向」：暖灰时间线 + 一句话摘录（原型 side-feed）。
 * 数据仍来自 FlowPresenter（StateEngine + tool overlay），只换呈现骨架。 */

import { chatThemeFontSize } from '../../../shared/chatAppearance';
import { useI18n } from '../../../shared/i18n';
import { translateLegacyText } from '../../../shared/i18n/legacy';
import { usePresenterSnapshot } from '../../../shared/design-mod/presenters/react';
import type { FlowPresenter } from '../../../shared/design-mod/presenters/types';
import { DesignAwareRegion } from '../../../shared/design-mod/regions';

function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function toolStatusNarrative(status: NonNullable<ReturnType<FlowPresenter['get']>['toolStatus']>, translate: (key: any) => string): string {
  const template = status.kind === 'waiting' ? translate('flow.toolStatus.waiting')
    : status.kind === 'failed' ? translate('flow.toolStatus.failed')
      : status.kind === 'outcome_unknown' ? translate('flow.toolStatus.outcomeUnknown')
        : status.kind === 'cancelled' ? translate('flow.toolStatus.cancelled')
          : status.kind === 'finished' ? translate('flow.toolStatus.finished')
            : translate('flow.toolStatus.calling');
  return template.replace('{label}', status.label);
}

export function SubFlow({ presenter }: { presenter: FlowPresenter }) {
  const { language, t } = useI18n();
  const snapshot = usePresenterSnapshot(presenter, 'official.sidebar.flow');
  const narrative = snapshot.toolStatus ? toolStatusNarrative(snapshot.toolStatus, t) : snapshot.narrative;
  const localizedNarrative = language === 'en-US' ? translateLegacyText(narrative) : narrative;

  return (
    <div data-sidebar-capability="flow" style={{ padding: 16, overflowY: 'auto', height: '100%' }}>
      {snapshot.error && <div style={{ color: 'var(--ink-3)', fontSize: chatThemeFontSize(11), marginBottom: 10 }}>{snapshot.error}</div>}
      <DesignAwareRegion id="chat.sidebar.flow.now">
        <div style={{
          padding: 12, borderLeft: '2px solid var(--accent-2)',
          background: 'var(--green-soft)', borderRadius: '0 8px 8px 0', marginBottom: 16,
        }}>
          <div className="mono" style={{ fontSize: chatThemeFontSize(9), color: 'var(--ink-3)', letterSpacing: 1.2, marginBottom: 4 }}>{t('v5.flow.nowLabel')}</div>
          <div className="serif" style={{ fontSize: chatThemeFontSize(12.5), lineHeight: 1.75, color: 'var(--ink-2)', fontStyle: 'italic' }}>
            {language === 'en-US' ? `“${localizedNarrative}”` : `「${localizedNarrative}」`}
          </div>
        </div>
      </DesignAwareRegion>

      <DesignAwareRegion id="chat.sidebar.flow.timeline">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-3)', letterSpacing: 1.2 }}>{t('v5.flow.recent')}</span>
          <div style={{ flex: 1, height: 1, background: 'var(--paper-edge)' }} />
        </div>
        <div style={{ display: 'grid' }}>
          {snapshot.timeline.length === 0 && (
            <div className="serif" style={{ fontSize: chatThemeFontSize(13), color: 'var(--ink-3)', fontStyle: 'italic', padding: '8px 2px' }}>{t('v5.flow.empty')}</div>
          )}
          {snapshot.timeline.map((entry, index) => (
            <div key={entry.id} style={{
              display: 'flex', gap: 12, padding: '10px 2px',
              borderBottom: index < snapshot.timeline.length - 1 ? '1px solid var(--paper-edge)' : 'none',
            }}>
              <div className="mono" style={{ fontSize: chatThemeFontSize(10.5), color: 'var(--ink-3)', paddingTop: 2, flexShrink: 0, minWidth: 38 }}>
                {formatTime(entry.timestamp)}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: chatThemeFontSize(13), color: 'var(--ink)', fontWeight: index === 0 ? 600 : 500, lineHeight: 1.5 }}>{entry.text}</div>
                {entry.mood && <div style={{ fontSize: chatThemeFontSize(10.5), color: 'var(--ink-3)', marginTop: 2 }}>{entry.mood}</div>}
              </div>
            </div>
          ))}
        </div>
      </DesignAwareRegion>
    </div>
  );
}
