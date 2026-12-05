import { OtherIcon } from '../../../shared/ui/OtherIcon';
/* ============================================================
 * Ribbon — v5 Everyday Life 左轨（原型 PresenceKit_v5_Everyday_Life.html）
 * 64px 深森轨：个人徽标 / SPACE / OUR LIFE / PLAY 分组 / 底部连接·桌宠·设置·日夜。
 * 旧的十几个混杂图标（日记·状态·归档·花园·群聊·玩耍·帮助）已按工单迁出：
 * 日记·花园进私密空间，其余无独立位的入口收进偏好设置「其他」。
 * ============================================================ */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../../shared/ui/UIKit';
import { wsClient } from '../../../shared/api/ws';
import type { ConnectionState } from '../../../shared/api/types';
import { DreamEntryButton } from '../../../shared/dream/DreamEntryButton';
import { getDayNight, subscribe as subscribeTheme, toggleDayNight } from '../../../shared/theme/registry';
import { useI18n } from '../../../shared/i18n';
import { getUserEmblem, setUserEmblemImage, setUserEmblemName, emblemInitial } from '../../../shared/userEmblem';
import { onUIPrefChange } from '../../../shared/uiPreferences';

function RailLabel({ children }: { children: string }) {
  return <div className="rail-group-label" aria-hidden="true" style={{ fontSize: 8, letterSpacing: 1.2, color: '#8fa092', margin: '8px 0 2px', fontFamily: 'var(--font-sans)' }}>{children}</div>;
}

function StudioGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l7 9-7 9-7-9z" /><path d="M5 12h14M12 3v18" />
    </svg>
  );
}

function HomeGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 11l8-7 8 7" /><path d="M6 9.5V20h12V9.5" /><path d="M10 20v-5h4v5" />
    </svg>
  );
}

function DayNightGlyph({ night }: { night: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" opacity={night ? 0.9 : 0.55} />
    </svg>
  );
}

function RailBtn({ label, active, collapsed, onClick, onIntent, children }: any) {
  const [hover, setHover] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [tipPos, setTipPos] = useState({ left: 0, top: 0 });
  const showTip = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) setTipPos({ left: rect.right + 10, top: rect.top + rect.height / 2 });
    setHover(true);
  };
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}
      onMouseEnter={() => { showTip(); onIntent?.(); }}
      onFocus={onIntent}
      onPointerDown={onIntent}
      onMouseLeave={() => setHover(false)}>
      <button ref={buttonRef} type="button" aria-label={label} aria-pressed={Boolean(active)} onClick={onClick} style={{
        width: 42, height: 42, borderRadius: 11,
        background: active ? '#e6eadf' : 'transparent',
        color: active ? '#283c30' : '#a9b8aa',
        border: 'none', cursor: 'pointer',
        display: 'grid', placeItems: 'center',
        position: 'relative', flexShrink: 0,
        transition: 'background 0.16s, color 0.16s',
      }}
        onMouseEnter={e => { if (!active) { e.currentTarget.style.background = '#435147'; e.currentTarget.style.color = '#f3f5ed'; } }}
        onMouseLeave={e => { if (!active) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#a9b8aa'; } }}
      >
        {children}
        {active && (
          <span aria-hidden="true" style={{ position: 'absolute', left: -11, top: 11, width: 3, height: 20, borderRadius: '0 3px 3px 0', background: '#d1dcc9' }} />
        )}
        {active && collapsed && (
          <span aria-hidden="true" style={{ position: 'absolute', right: 5, bottom: 5, width: 5, height: 5, borderRadius: '50%', background: 'var(--accent)' }} />
        )}
      </button>
      {hover && typeof document !== 'undefined' && createPortal(
        <div style={{
          position: 'fixed', left: tipPos.left, top: tipPos.top, transform: 'translateY(-50%)',
          background: '#2c3930', color: '#f3f3e9', border: '1px solid #48584b', borderRadius: 7,
          padding: '5px 9px', fontSize: 11, whiteSpace: 'nowrap', pointerEvents: 'none',
          zIndex: 300, boxShadow: '0 8px 20px rgba(0,0,0,0.25)',
        }}>{label}</div>, document.body)}
    </div>
  );
}

function EmblemEditor({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(() => getUserEmblem().name);
  const [image, setImage] = useState<string | null>(() => getUserEmblem().imageDataUrl);
  const fileRef = useRef<HTMLInputElement>(null);
  const onFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => setImage(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(file);
  };
  return (
    <div role="dialog" aria-label={t('v5.emblem.title')} style={{
      position: 'absolute', left: 74, top: 12, width: 264, zIndex: 320,
      background: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--paper-edge)',
      borderRadius: 12, boxShadow: '0 20px 50px rgba(0,0,0,0.28)', padding: 16,
    }}>
      <div className="serif" style={{ fontSize: 15, fontWeight: 600 }}>{t('v5.emblem.title')}</div>
      <div style={{ fontSize: 11, color: 'var(--ink-2)', marginTop: 4, lineHeight: 1.6 }}>{t('v5.emblem.hint')}</div>
      <label style={{ display: 'block', fontSize: 11, color: 'var(--ink-2)', marginTop: 12 }}>{t('v5.emblem.nameLabel')}</label>
      <input value={name} onChange={e => setName(e.target.value)} placeholder={t('v5.emblem.namePlaceholder')}
        style={{ width: '100%', marginTop: 4, padding: '7px 9px', border: '1px solid var(--paper-edge)', borderRadius: 7, background: 'var(--paper-2)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 13 }} />
      <label style={{ display: 'block', fontSize: 11, color: 'var(--ink-2)', marginTop: 12 }}>{t('v5.emblem.imageLabel')}</label>
      <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center' }}>
        <span aria-hidden="true" style={{
          width: 36, height: 36, borderRadius: 11, background: image ? undefined : '#e7e9dd',
          backgroundImage: image ? `url("${image}")` : undefined, backgroundSize: 'cover', backgroundPosition: 'center',
          color: '#293b2f', display: 'grid', placeItems: 'center', fontFamily: 'var(--font-serif)', fontWeight: 600, fontSize: 17,
          border: '1px solid var(--paper-edge)',
        }}>{image ? '' : emblemInitial(name)}</span>
        <button type="button" onClick={() => fileRef.current?.click()} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--paper-edge)', background: 'var(--paper-2)', color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.emblem.chooseImage')}</button>
        {image && <button type="button" onClick={() => setImage(null)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--paper-edge)', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.emblem.reset')}</button>}
        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
          onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
        <button type="button" onClick={onClose} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid var(--paper-edge)', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('chat.control.cancel')}</button>
        <button type="button" onClick={() => { setUserEmblemName(name); setUserEmblemImage(image); onClose(); }} style={{ padding: '6px 12px', borderRadius: 7, border: 'none', background: 'var(--forest)', color: 'var(--on-forest)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.emblem.save')}</button>
      </div>
    </div>
  );
}

export function Ribbon({
  view, sidebarOpen, onChatOpen, onStudioOpen, otherOpen, onOtherOpen, studioNavOpen, onStudioIntent,
  privateNavOpen, onPrivateOpen,
  petVisible, onPetToggle, petBusy, petError, onPetRetry,
  onOpenPrefs, onPrefsIntent,
  dreamWindowOpen, onDreamToggle, onDreamIntent,
  activityActive, onActivityOpen, onActivityIntent,
}: any) {
  const { t } = useI18n();
  const [connState, setConnState] = useState<ConnectionState>(wsClient.getState());
  const [dayNightActive, setDayNightActive] = useState<'day' | 'night'>(() => getDayNight().active);
  const [emblem, setEmblem] = useState(() => getUserEmblem());
  const [emblemOpen, setEmblemOpen] = useState(false);
  useEffect(() => wsClient.on('state', setConnState), []);
  useEffect(() => subscribeTheme(() => setDayNightActive(getDayNight().active)), []);
  useEffect(() => onUIPrefChange(key => {
    if (key === 'user.displayName' || key === 'user.emblemImage') setEmblem(getUserEmblem());
  }), []);

  const connLabel = connState === 'connected' ? t('v5.conn.online')
    : connState === 'connecting' ? t('v5.conn.connecting')
      : connState === 'auth-failed' ? t('v5.conn.authFailed')
        : t('v5.conn.disconnected');
  const connColor = connState === 'connected' ? '#8fce7e'
    : connState === 'connecting' ? 'var(--status-connecting)' : 'var(--status-error)';

  return (
    <div className="chat-ribbon" style={{
      width: 64, flexShrink: 0, height: '100%',
      background: 'var(--forest)',
      borderRight: '1px solid var(--forest-line)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', padding: '13px 0 12px', gap: 6,
      zIndex: 20, position: 'relative',
    }}>
      {/* 个人徽标（用户本人，不是角色） */}
      <button type="button" aria-label={t('v5.emblem.title')} onClick={() => setEmblemOpen(open => !open)} style={{
        width: 36, height: 36, borderRadius: 11, flexShrink: 0,
        border: '1px solid rgba(255,255,255,0.16)',
        background: emblem.imageDataUrl ? undefined : '#e7e9dd',
        backgroundImage: emblem.imageDataUrl ? `url("${emblem.imageDataUrl}")` : undefined,
        backgroundSize: 'cover', backgroundPosition: 'center',
        color: '#293b2f', display: 'grid', placeItems: 'center',
        fontFamily: 'var(--font-serif)', fontWeight: 600, fontSize: 17,
        cursor: 'pointer', padding: 0, marginBottom: 8, overflow: 'hidden',
      }}>
        {emblem.imageDataUrl ? '' : emblemInitial(emblem.name)}
      </button>
      {emblemOpen && <EmblemEditor onClose={() => setEmblemOpen(false)} />}

      <div className="chat-ribbon__scroll">
      <RailLabel>{t('v5.nav.group.space')}</RailLabel>
      <RailBtn label={t('v5.nav.chatToggle')} active={view === 'chat' && !activityActive} collapsed={view === 'chat' && !activityActive && !sidebarOpen} onClick={onChatOpen}>
        <Icon name="chat" size={18} strokeWidth={1.6} />
      </RailBtn>
      <RailBtn label={t('v5.nav.studioToggle')} active={view === 'studio'} collapsed={view === 'studio' && !studioNavOpen} onClick={onStudioOpen} onIntent={onStudioIntent}>
        <StudioGlyph />
      </RailBtn>

      <RailLabel>{t('v5.nav.group.ourLife')}</RailLabel>
      <RailBtn label={t('v5.nav.privateToggle')} active={view === 'private'} collapsed={view === 'private' && !privateNavOpen} onClick={onPrivateOpen}>
        <HomeGlyph />
      </RailBtn>

      <RailLabel>{t('v5.nav.group.play')}</RailLabel>
      <RailBtn label={t('v5.nav.activity')} active={activityActive} onClick={onActivityOpen} onIntent={onActivityIntent}>
        <Icon name="grid2" size={18} strokeWidth={1.6} />
      </RailBtn>
      <div onPointerEnter={onDreamIntent} onFocus={onDreamIntent} onPointerDown={onDreamIntent}>
        <DreamEntryButton active={dreamWindowOpen} onToggle={onDreamToggle} />
      </div>

      </div>

      <div className="chat-ribbon__footer">

      <div className="rail-conn" role="status" aria-label={connLabel} title={connLabel} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9, color: '#93a695', marginBottom: 4 }}>
        <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: connColor }} />
        <span className="rail-conn-label">{connLabel}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        <RailBtn label={petError ? t('pet.retry') : t('v5.nav.pet')} active={petVisible} onClick={petError ? onPetRetry : onPetToggle}>
          {petBusy ? <span aria-hidden="true">...</span> : <Icon name="pet" size={18} strokeWidth={1.6} />}
        </RailBtn>
        <RailBtn label={t('settings.category.other')} active={otherOpen} onClick={onOtherOpen}><OtherIcon /></RailBtn>
        <RailBtn label={t('v5.nav.settings')} active={false} onClick={onOpenPrefs} onIntent={onPrefsIntent}>
          <Icon name="settings" size={18} strokeWidth={1.6} />
        </RailBtn>
        <RailBtn label={dayNightActive === 'night' ? t('v5.nav.dayNight.toDay') : t('v5.nav.dayNight.toNight')} active={false}
          onClick={() => toggleDayNight().catch(console.warn)}>
          <DayNightGlyph night={dayNightActive === 'night'} />
        </RailBtn>
      </div>
      </div>
    </div>
  );
}
