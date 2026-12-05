/* ============================================================
 * PrivateSpaceWindow — v5「私密空间（Only Us）」（工单 Phase 1）
 * 二级左侧栏 + 视图切换，与左轨联动收起；内容全部接真实 presenter：
 * 日记 /diary/list、花园 GET /garden/state、动向时间线、状态轻提示。
 * 共同记忆只汇总已有数据源；纪念日无接口时诚实空态，严禁假数据。
 * ============================================================ */

import { useState } from 'react';
import { Icon } from '../../shared/ui/UIKit';
import { useI18n } from '../../shared/i18n';
import { getUIPref, setUIPref } from '../../shared/uiPreferences';
import type { SidebarPresenters } from '../../shared/design-mod/presenters';
import { MemoriesSection } from './components/MemoriesSection';
import { DiarySection } from './components/DiarySection';
import { GardenScene } from './components/GardenScene';
import { LifeSection } from './components/LifeSection';

export type PrivateSection = 'memories' | 'diary' | 'garden' | 'life';

const SECTIONS: Array<{ key: PrivateSection; icon: string; labelKey: string }> = [
  { key: 'memories', icon: 'sparkle', labelKey: 'v5.private.section.memories' },
  { key: 'diary', icon: 'diary', labelKey: 'v5.private.section.diary' },
  { key: 'garden', icon: 'flower', labelKey: 'v5.private.section.garden' },
  { key: 'life', icon: 'clock', labelKey: 'v5.private.section.life' },
];

function initialSection(): PrivateSection {
  const saved = getUIPref<string>('private.section', 'memories');
  return SECTIONS.some(s => s.key === saved) ? (saved as PrivateSection) : 'memories';
}

export function PrivateSpaceWindow({ presenters, navOpen, onToggleNav, characterAvatarDataUrl }: {
  presenters: SidebarPresenters;
  navOpen: boolean;
  onToggleNav: () => void;
  characterAvatarDataUrl: string | null;
}) {
  const { t } = useI18n();
  const [section, setSection] = useState<PrivateSection>(initialSection);
  const select = (next: PrivateSection) => {
    setSection(next);
    setUIPref('private.section', next);
  };

  return (
    <div style={{ display: 'flex', flex: 1, minHeight: 0, height: '100%', background: 'var(--paper)' }}>
      {navOpen && (
        <aside style={{
          width: 232, flexShrink: 0, minHeight: 0, overflowY: 'auto',
          background: 'var(--paper-3)', borderRight: '1px solid var(--paper-edge)',
          display: 'flex', flexDirection: 'column', padding: '20px 14px 16px',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '0 4px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2 }}>{t('v5.private.kicker')}</div>
              <div className="serif" style={{ fontSize: 20, fontWeight: 600, margin: '5px 0 4px' }}>{t('v5.private.title')}</div>
              <div style={{ fontSize: 11, lineHeight: 1.65, color: 'var(--ink-2)' }}>{t('v5.private.description')}</div>
            </div>
            <button type="button" onClick={onToggleNav} title={t('v5.private.collapse')} aria-label={t('v5.private.collapse')} style={{
              width: 26, height: 26, borderRadius: 7, flexShrink: 0,
              background: 'transparent', border: '1px solid var(--paper-edge)',
              color: 'var(--ink-2)', cursor: 'pointer', fontSize: 14, lineHeight: 1, fontFamily: 'inherit',
            }}>«</button>
          </div>
          <nav style={{ display: 'grid', gap: 4, marginTop: 18 }}>
            {SECTIONS.map(({ key, icon, labelKey }) => {
              const active = section === key;
              return (
                <button key={key} type="button" aria-pressed={active} onClick={() => select(key)} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px',
                  borderRadius: 9, border: '1px solid transparent', cursor: 'pointer', textAlign: 'left',
                  background: active ? 'var(--paper)' : 'transparent',
                  borderColor: active ? 'var(--paper-edge)' : 'transparent',
                  color: active ? 'var(--ink)' : 'var(--ink-2)',
                  fontFamily: 'inherit', fontSize: 13, fontWeight: active ? 600 : 500,
                }}>
                  <Icon name={icon} size={16} strokeWidth={1.6} />
                  {t(labelKey as any)}
                </button>
              );
            })}
          </nav>
          <div style={{ flex: 1 }} />
          <div style={{ fontSize: 10.5, color: 'var(--ink-3)', lineHeight: 1.6, padding: '0 4px' }}>{t('v5.private.readonlyNote')}</div>
        </aside>
      )}

      <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', background: 'var(--paper)', position: 'relative' }}>
        {!navOpen && (
          <button type="button" onClick={onToggleNav} title={t('v5.private.expand')} aria-label={t('v5.private.expand')} style={{
            position: 'absolute', top: 16, left: 16, zIndex: 10,
            width: 28, height: 28, borderRadius: 8,
            background: 'var(--paper-2)', border: '1px solid var(--paper-edge)',
            color: 'var(--ink-2)', cursor: 'pointer', fontSize: 14, lineHeight: 1, fontFamily: 'inherit',
            boxShadow: '0 4px 14px rgba(53,58,54,0.10)',
          }}>▸</button>
        )}
        <div style={{ padding: '24px 28px', maxWidth: 1120, width: '100%', margin: '0 auto' }}>
          {section === 'memories' && <MemoriesSection presenters={presenters} characterAvatarDataUrl={characterAvatarDataUrl} />}
          {section === 'diary' && <DiarySection presenter={presenters.diary} />}
          {section === 'garden' && <GardenScene presenter={presenters.garden} />}
          {section === 'life' && <LifeSection presenter={presenters.status} />}
        </div>
      </div>
    </div>
  );
}
