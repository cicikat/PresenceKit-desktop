/* ============================================================
 * Ribbon — 左侧固定功能图标条
 * Phase 2d.0: 删除 book（对话信息）按钮、sparkle（控制台）按钮，规范→帮助
 * ============================================================ */

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../../shared/ui/UIKit';
import { wsClient } from '../../../shared/api/ws';
import type { ConnectionState } from '../../../shared/api/types';
import { DreamEntryButton } from '../../../shared/dream/DreamEntryButton';
import { chatThemeFontSize } from '../../../shared/chatAppearance';
import { getDayNight, subscribe as subscribeTheme, toggleDayNight } from '../../../shared/theme/registry';
import { useI18n } from '../../../shared/i18n';

function Sep() {
  return <div style={{ width: 24, height: 1, background: 'var(--forest-line)', margin: '6px 0' }} />;
}

function HeartIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20s-7-4.6-7-9.5A3.5 3.5 0 0 1 12 7a3.5 3.5 0 0 1 7 3.5C19 15.4 12 20 12 20z" />
    </svg>
  );
}

function RibBtn({ icon, label, active, onClick, customIcon, onIntent }: any) {
  const [hover, setHover] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [tooltipPosition, setTooltipPosition] = useState({ left: 0, top: 0 });
  const showTooltip = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) setTooltipPosition({ left: Math.min(window.innerWidth - 8, rect.right + 8), top: Math.max(8, Math.min(window.innerHeight - 8, rect.top + rect.height / 2)) });
    setHover(true);
  };
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}
      onMouseEnter={() => { showTooltip(); onIntent?.(); }}
      onFocus={onIntent}
      onPointerDown={onIntent}
      onMouseLeave={() => setHover(false)}>
      <button ref={buttonRef} aria-label={label} aria-pressed={Boolean(active)} onClick={onClick} style={{
        width: 38, height: 38, borderRadius: 'var(--radius-md)',
        background: active ? 'var(--on-forest)' : 'transparent',
        color: active ? 'var(--forest)' : 'var(--on-forest-2)',
        border: 'none', cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        position: 'relative', flexShrink: 0,
        transition: 'background 0.15s, color 0.15s',
      }}>
        {customIcon ?? <Icon name={icon} size={18} strokeWidth={1.6} />}
        {active && (
          <span style={{
            position: 'absolute', left: -10, top: 9, bottom: 9,
            width: 3, borderRadius: '0 2px 2px 0',
            background: 'var(--on-forest)',
          }} />
        )}
      </button>
      {hover && typeof document !== 'undefined' && createPortal(
        <div className="mono" style={{
          position: 'fixed', left: tooltipPosition.left, top: tooltipPosition.top, transform: 'translateY(-50%)',
          padding: '3px 8px',
          background: 'var(--ink)', color: 'var(--paper)',
          borderRadius: 'var(--radius-sm)',
          fontSize: chatThemeFontSize(10), letterSpacing: 1.2, fontWeight: 600,
          whiteSpace: 'nowrap', pointerEvents: 'none',
          zIndex: 200,
          boxShadow: '0 4px 12px var(--shadow-rgb-mix)',
        }}>{label}</div>, document.body)}
    </div>
  );
}

export function Ribbon({
  sidebarOpen, sidebarTab, onSidebarTab, onCloseSidebar,
  petVisible, onPetToggle,
  petBusy, petError, onPetRetry,
  onOpenSpec, onOpenPrefs,
  dreamWindowOpen, onDreamToggle,
  onActivityOpen, activityActive, groupActive,
  onToyOpen, onOpenArchive,
  playModeEnabled,
  onGroupOpen,
  onPrefsIntent, onActivityIntent, onDreamIntent,
}: any) {
  const { t } = useI18n();
  const [connState, setConnState] = useState<ConnectionState>(wsClient.getState());
  const [dayNightActive, setDayNightActive] = useState<'day' | 'night'>(() => getDayNight().active);
  useEffect(() => wsClient.on('state', setConnState), []);
  useEffect(() => subscribeTheme(() => setDayNightActive(getDayNight().active)), []);

  return (
    <div className="chat-ribbon" style={{
      width: 52, flexShrink: 0, height: '100%',
      background: 'var(--forest)',
      borderRight: '1px solid var(--forest-1)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', padding: '12px 0',
      zIndex: 10, position: 'relative',
    }}>
      <div className="chat-ribbon__scroll">
        {/* logo + 连接状态角标 */}
        <div style={{ position: 'relative', marginBottom: 6, flexShrink: 0 }}>
          <div style={{
            width: 32, height: 32, borderRadius: 'var(--radius-md)',
            background: 'var(--on-forest)', color: 'var(--forest)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Icon name="logo" size={18} strokeWidth={1.8} />
          </div>
          {(connState === 'connecting' || connState === 'disconnected' || connState === 'auth-failed') && (
            <div
              title={
                connState === 'connecting'
                  ? t('connection.status.connecting')
                  : connState === 'auth-failed'
                    ? t('connection.status.authFailed')
                    : t('connection.status.disconnected')
              }
              style={{
                position: 'absolute', bottom: -2, right: -2,
                width: 8, height: 8, borderRadius: '50%',
                background: connState === 'connecting' ? 'var(--status-connecting)' : 'var(--status-error)',
                border: '1.5px solid var(--forest)',
              }}
            />
          )}
        </div>
        <Sep />
        <RibBtn icon="pulse"  label="动向"
          active={sidebarOpen && sidebarTab === 'flow'}
          onClick={() => { if (sidebarOpen && sidebarTab === 'flow') onCloseSidebar(); else onSidebarTab('flow'); }} />
        <RibBtn icon="diary"  label="日记"
          active={sidebarOpen && sidebarTab === 'diary'}
          onClick={() => { if (sidebarOpen && sidebarTab === 'diary') onCloseSidebar(); else onSidebarTab('diary'); }} />
        <RibBtn icon="mood"   label="状态"
          active={sidebarOpen && sidebarTab === 'status'}
          onClick={() => { if (sidebarOpen && sidebarTab === 'status') onCloseSidebar(); else onSidebarTab('status'); }} />
        <RibBtn label={t('chat.control.archive')} onClick={onOpenArchive}
          customIcon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="5" rx="1" /><path d="M5 8v12h14V8M10 12h4" /></svg>} />
        <RibBtn icon="flower" label="花园"
          active={sidebarOpen && sidebarTab === 'garden'}
          onClick={() => { if (sidebarOpen && sidebarTab === 'garden') onCloseSidebar(); else onSidebarTab('garden'); }} />
        <Sep />
        <div onPointerEnter={onDreamIntent} onFocus={onDreamIntent} onPointerDown={onDreamIntent}>
          <DreamEntryButton active={dreamWindowOpen} onToggle={onDreamToggle} />
        </div>
        <RibBtn icon="grid2" label="一起做事" active={activityActive} onClick={onActivityOpen} onIntent={onActivityIntent} />
        {playModeEnabled && (
          <RibBtn label="玩耍模式" customIcon={<HeartIcon />} onClick={onToyOpen} />
        )}
        <RibBtn icon="chat"  label="群聊" active={groupActive} onClick={onGroupOpen} />
        <RibBtn icon="pet" label={petError ? t('pet.retry') : t('pet.toggle')} active={petVisible} onClick={petError ? onPetRetry : onPetToggle} customIcon={petBusy ? <span aria-hidden="true">...</span> : undefined} />
      </div>
      <div className="chat-ribbon__footer">
        <RibBtn icon="settings" label="偏好" onClick={onOpenPrefs} onIntent={onPrefsIntent} />
        <RibBtn icon="spec"     label="帮助" onClick={onOpenSpec} />
        <Sep />
        <RibBtn
          icon={dayNightActive === 'night' ? 'mood' : 'sparkle'}
          label={dayNightActive === 'night' ? '日间' : '夜间'}
          onClick={() => toggleDayNight().catch(console.warn)} />
      </div>
    </div>
  );
}
