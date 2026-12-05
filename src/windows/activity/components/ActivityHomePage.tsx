/* ============================================================
 * ActivityHomePage — v5「一起做事」首页（工单 Phase 2.1）
 * 暖纸滚动页：活动卡片网格（沿用既有四个子页路由）+ MCP 状态区。
 * 卡片文案全部走 i18n；activity command 与字段形状不在此文件。
 * ============================================================ */

import type { ActivityTab } from './ActivityRibbon';
import { useI18n } from '../../../shared/i18n';
import { McpStatusGrid } from './McpStatusGrid';

interface ActivityCard {
  tab: ActivityTab;
  tagKey: string;
  titleKey: string;
  hintKey: string;
  tagBackground: string;
}

const CARDS: ActivityCard[] = [
  { tab: 'reading', tagKey: 'v5.activity.tag.reading', titleKey: 'v5.activity.card.reading', hintKey: 'v5.activity.card.readingHint', tagBackground: 'var(--green-soft)' },
  { tab: 'gomoku', tagKey: 'v5.activity.tag.games', titleKey: 'v5.activity.card.gomoku', hintKey: 'v5.activity.card.gomokuHint', tagBackground: 'var(--blue-soft)' },
  { tab: 'chess', tagKey: 'v5.activity.tag.games', titleKey: 'v5.activity.card.chess', hintKey: 'v5.activity.card.chessHint', tagBackground: 'var(--blue-soft)' },
  { tab: 'dream-seed', tagKey: 'v5.activity.tag.coplay', titleKey: 'activity.dreamSeed.title', hintKey: 'v5.activity.card.dreamSeedHint', tagBackground: 'var(--copper-soft)' },
];

export function ActivityHomePage({ onSelect }: { onSelect: (tab: ActivityTab) => void }) {
  const { t } = useI18n();
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '26px 30px 34px', background: 'var(--paper-2)', color: 'var(--ink)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, maxWidth: 1100, margin: '0 auto 12px' }}>
        <div>
          <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2 }}>{t('v5.activity.kicker')}</div>
          <h2 className="serif" style={{ fontSize: 18, fontWeight: 600, margin: '4px 0 0', color: 'var(--ink)' }}>{t('activity.window.label')}</h2>
        </div>
        <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>{t('v5.activity.subtitle')}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 14, maxWidth: 1100, margin: '0 auto 28px' }}>
        {CARDS.map(card => (
          <button
            key={card.tab}
            type="button"
            onClick={() => onSelect(card.tab)}
            style={{
              background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 14,
              padding: 18, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
              boxShadow: '0 6px 24px rgba(0,0,0,0.04)', display: 'flex', flexDirection: 'column',
            }}
          >
            <span style={{
              alignSelf: 'flex-start', padding: '3px 8px', borderRadius: 999,
              background: card.tagBackground, color: 'var(--ink-2)', fontSize: 10,
            }}>{t(card.tagKey as any)}</span>
            <span className="serif" style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)', margin: '10px 0 6px' }}>{t(card.titleKey as any)}</span>
            <span style={{ fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.6 }}>{t(card.hintKey as any)}</span>
          </button>
        ))}
      </div>

      <McpStatusGrid />
    </div>
  );
}
