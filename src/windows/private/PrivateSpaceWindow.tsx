import '../../shared/theme/private-space.css';
/* ============================================================
 * PrivateSpaceWindow — v5「私密空间（Only Us）」（工单 Phase 1）
 * 二级左侧栏 + 视图切换，与左轨联动收起；内容全部接真实 presenter：
 * 日记 /diary/list、花园 GET /garden/state、记忆概括与状态轻提示。
 * 共同记忆读取正式记忆摘要，封面为独立本机外观；纪念日无接口时留空。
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
        <aside className="everyday-private-nav">
          <div className="everyday-private-head" style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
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
          <div className="private-nav-group" aria-hidden="true">{t('v5.nav.group.ourLife')}</div>
          <nav className="everyday-private-items">
            {SECTIONS.map(({ key, icon, labelKey }) => {
              const active = section === key;
              return (
                <button key={key} type="button" aria-pressed={active} onClick={() => select(key)}>
                  <Icon name={icon} size={16} strokeWidth={1.6} />
                  {t(labelKey as any)}
                </button>
              );
            })}
          </nav>
          <div style={{ flex: 1 }} />
          <div className="everyday-private-foot">{t('v5.private.readonlyNote')}</div>
        </aside>
      )}

      <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', background: 'var(--paper)', position: 'relative', display: 'flex', flexDirection: 'column' }}>
        {!navOpen && (
          <button type="button" onClick={onToggleNav} title={t('v5.private.expand')} aria-label={t('v5.private.expand')} style={{
            position: 'absolute', top: 16, left: 16, zIndex: 10,
            width: 28, height: 28, borderRadius: 8,
            background: 'var(--paper-2)', border: '1px solid var(--paper-edge)',
            color: 'var(--ink-2)', cursor: 'pointer', fontSize: 14, lineHeight: 1, fontFamily: 'inherit',
            boxShadow: '0 4px 14px rgba(53,58,54,0.10)',
          }}>▸</button>
        )}
        <div style={{ padding: section === 'garden' ? 0 : navOpen ? '24px 28px' : '56px 28px 24px', maxWidth: section === 'garden' ? undefined : 1120, height: section === 'garden' ? '100%' : undefined, width: '100%', margin: section === 'memories' ? 'auto' : '0 auto', flexShrink: 0 }}>
          {section === 'memories' && <MemoriesSection presenters={presenters} characterAvatarDataUrl={characterAvatarDataUrl} />}
          {section === 'diary' && <DiarySection presenter={presenters.diary} />}
          {section === 'garden' && <GardenScene presenter={presenters.garden} />}
          {section === 'life' && <LifeSection presenter={presenters.status} />}
        </div>
      </div>
    </div>
  );
}
