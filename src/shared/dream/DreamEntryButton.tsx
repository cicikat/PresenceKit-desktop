import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import './DreamEntryButton.css';

interface DreamEntryButtonProps {
  active: boolean;
  onToggle: () => void;
}

export function DreamEntryButton({ active, onToggle }: DreamEntryButtonProps) {
  const [hover, setHover] = useState(false);
  const { t } = useI18n();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const label = t(active ? 'dream.entry.close' : 'dream.entry.open');
  const show = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({ left: Math.max(8, Math.min(rect.right + 10, window.innerWidth - 140)), top: rect.top + rect.height / 2 });
    setHover(true);
  };
  useEffect(() => {
    const hide = () => setHover(false);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => { window.removeEventListener('resize', hide); window.removeEventListener('scroll', hide, true); };
  }, []);

  return (
    <div
      className="dream-entry"
      onMouseEnter={show}
      onMouseLeave={() => setHover(false)}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`dream-entry__button${active ? ' is-active' : ''}`}
        aria-label={label}
        onFocus={show}
        onBlur={() => setHover(false)}
        onClick={() => { setHover(false); onToggle(); }}
      >
        <span className="dream-entry__moon" />
      </button>
      {hover && createPortal(<div className="dream-entry__tooltip" role="tooltip" style={position}>{label}</div>, document.body)}
    </div>
  );
}
