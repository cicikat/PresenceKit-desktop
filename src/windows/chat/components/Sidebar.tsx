/* ============================================================
 * Sidebar — v5 对话副栏：原生壳默认「今天的动向」，其他入口可打开原状态面板。
 * 日记 / 花园已迁入私密空间（src/windows/private/），状态只在私密空间
 * 「生活与纪念日」里以轻提示呈现，不再有 TELEMETRY 数值墙。
 * 注意：DesignMod 能力契约（shell=false 的 SidebarCapability）仍按 tab
 * 提供 flow/garden/diary/status 四个 presenter 表面，工单红线要求完整
 * 保留 DesignModHost 契约，原生壳默认 flow，status 由「其他」显式进入。
 * ============================================================ */

import { useEffect, useRef } from 'react';
import { SubGarden } from './SubGarden';
import { SubDiary } from '../../../shared/diary/SubDiary';
import { SubStatus } from './SubStatus';
import { SubFlow } from './SubFlow';
import { chatThemeFontSize } from '../../../shared/chatAppearance';
import { ErrorBoundary } from '../../../shared/ui/ErrorBoundary';
import { useDesignMounts } from '../../../shared/design-mod/mounts';
import { useI18n } from '../../../shared/i18n';
import type { SidebarPresenters } from '../../../shared/design-mod/presenters';

export function SidebarPanel({ engine, toolStatus, presenters, sidebarRectRef, tab, onClose, paused = false }: any) {
  const { active } = useDesignMounts();
  if (active) return null;
  return <SidebarCapability presenters={presenters} sidebarRectRef={sidebarRectRef} tab={tab} onClose={onClose} shell />;
}

export function SidebarCapability({ presenters, sidebarRectRef, tab, onClose, shell = false }: { presenters: SidebarPresenters; sidebarRectRef: any; tab: 'flow' | 'garden' | 'diary' | 'status'; onClose?: () => void; shell?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();

  useEffect(() => {
    const update = () => {
      if (rootRef.current && sidebarRectRef) sidebarRectRef.current = rootRef.current.getBoundingClientRect();
    };
    update();
    window.addEventListener('resize', update);
    const h = setInterval(update, 1000);
    return () => { window.removeEventListener('resize', update); clearInterval(h); };
  }, []);

  // Native shell: moments by default; status remains reachable through Other.
  const effectiveTab = shell && tab !== 'status' ? 'flow' : tab;
  const content = (
    <ErrorBoundary fallbackLabel={t('v5.flow.title')}>
      {effectiveTab === 'flow' ? (
        <SubFlow presenter={presenters.flow} />
      ) : effectiveTab === 'garden' ? (
        <SubGarden presenter={presenters.garden} />
      ) : effectiveTab === 'diary' ? (
        <SubDiary presenter={presenters.diary} />
      ) : (
        <SubStatus presenter={presenters.status} />
      )}
    </ErrorBoundary>
  );

  if (!shell) {
    return (
      <div ref={rootRef} style={{
        height: '100%', background: 'var(--forest)', color: 'var(--on-forest)',
        display: 'flex', flexDirection: 'column',
      }}>
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>{content}</div>
      </div>
    );
  }

  return (
    <div ref={rootRef} style={{
      height: '100%', background: 'var(--paper-3)', color: 'var(--ink)',
      display: 'flex', flexDirection: 'column',
      borderRight: '1px solid var(--paper-edge)',
    }}>
      <div style={{
        padding: '20px 18px 15px', borderBottom: '1px solid var(--paper-edge)',
        display: 'flex', alignItems: 'flex-start', gap: 8, position: 'relative',
      }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-3)', letterSpacing: 1.2 }}>
            {effectiveTab === 'status' ? t('settings.category.other') : t('v5.flow.kicker')}
          </div>
          <div className="serif" style={{ fontSize: chatThemeFontSize(20), fontWeight: 600, color: 'var(--ink)', margin: '5px 0 4px' }}>
            {t(effectiveTab === 'status' ? 'v5.other.status' : 'v5.flow.title')}
          </div>
          <div style={{ fontSize: chatThemeFontSize(11), lineHeight: 1.65, color: 'var(--ink-2)' }}>
            {t(effectiveTab === 'status' ? 'v5.other.statusHint' : 'v5.flow.description')}
          </div>
        </div>
        <button type="button" onClick={onClose} title={t('v5.flow.collapse')} aria-label={t('v5.flow.collapse')} style={{
          width: 26, height: 26, borderRadius: 7, flexShrink: 0,
          background: 'transparent', border: '1px solid var(--paper-edge)',
          color: 'var(--ink-2)', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: chatThemeFontSize(14), lineHeight: 1, fontFamily: 'inherit',
        }}>«</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {content}
      </div>
    </div>
  );
}
