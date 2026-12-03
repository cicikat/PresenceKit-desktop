// Chat avatars (extracted from ChatPanel.tsx, Phase 2).
import { useEffect, useRef } from 'react';
import { MOOD_TABLE } from '../../../shared/state/store';

export function ChatAvatar({ hue, size = 40 }: any) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size}>
      <defs>
        <radialGradient id={`cv-${Math.floor(hue)}-${size}`} cx="42%" cy="38%">
          <stop offset="0%" stopColor={`oklch(0.95 0.04 ${hue})`} />
          <stop offset="100%" stopColor={`oklch(0.75 0.07 ${hue})`} />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="18" fill={`url(#cv-${Math.floor(hue)}-${size})`} stroke={`oklch(0.50 0.06 ${hue} / 0.3)`} strokeWidth="0.8" />
      <circle cx="14.5" cy="19" r="2.2" fill={`oklch(0.22 0.05 ${hue})`} />
      <circle cx="25.5" cy="19" r="2.2" fill={`oklch(0.22 0.05 ${hue})`} />
      <path d="M 15 26 q 5 3 10 0" stroke={`oklch(0.30 0.05 ${hue})`} strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function BreathingAvatar({
  engine,
  hue,
  size,
  dataUrl,
}: {
  engine: any;
  hue: number;
  size: number;
  dataUrl?: string | null;
}) {
  const elemRef = useRef<any>(null);

  useEffect(() => {
    let raf: number;
    const loop = (t: number) => {
      const mood = engine.get().mood;
      const cfg = MOOD_TABLE[mood];
      const scale = 1 + Math.sin(t / cfg.breathePeriod * Math.PI * 2) * cfg.breatheDepth * 0.7;
      if (elemRef.current) {
        elemRef.current.style.transform = `scale(${scale})`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  if (dataUrl) {
    return (
      <img
        ref={elemRef}
        src={dataUrl}
        style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', transition: 'transform 0.12s ease-out' }}
      />
    );
  }

  return (
    <div ref={elemRef} style={{ display: 'inline-flex', transition: 'transform 0.12s ease-out' }}>
      <ChatAvatar hue={hue} size={size} />
    </div>
  );
}

