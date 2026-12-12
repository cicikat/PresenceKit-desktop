// Chat avatars (extracted from ChatPanel.tsx, Phase 2).
import { useEffect, useRef } from 'react';
import { MOOD_TABLE } from '../../../shared/state/store';

import { ActiveCharacterAvatar as ChatAvatar } from '../../../shared/ui/CharacterAvatar';

export { ChatAvatar };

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

  return (
    <div ref={elemRef} style={{ display: 'inline-flex', transition: 'transform 0.12s ease-out' }}>
      <ChatAvatar hue={hue} size={size} dataUrl={dataUrl} />
    </div>
  );
}

