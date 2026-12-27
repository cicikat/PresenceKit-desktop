/// <reference lib="es2022.intl" />
import { useState, useSyncExternalStore } from 'react';
import { getActiveCharacterInfo, subscribeActiveCharacter } from '../activeCharacter';

const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

function characterInitial(name?: string | null): string {
  const text = name?.trim().normalize('NFC');
  if (!text) return 'A';
  const glyph = segmenter?.segment(text).containing(0)?.segment ?? Array.from(text)[0];
  const upper = glyph.toUpperCase();
  return Array.from(upper).length > Array.from(glyph).length ? glyph : upper;
}

type Props = { name?: string | null; size: number; dataUrl?: string | null; hue?: number };

function Portrait({ name, dataUrl, size, hue = 232 }: Props) {
  // New bubbles reuse the browser's cached image without a fallback frame.
  const [failed, setFailed] = useState(false);
  const showImage = !!dataUrl && !failed;
  const tone = Number.isFinite(hue) ? hue : 232;
  return (
    <span aria-hidden="true" data-character-avatar={showImage ? 'image' : 'initial'} style={{
      width: size, height: size, display: 'inline-grid', flexShrink: 0, placeItems: 'center',
      position: 'relative', overflow: 'hidden', borderRadius: '50%', lineHeight: 1,
      background: `oklch(0.9 0.04 ${tone})`, color: `oklch(0.34 0.07 ${tone})`,
      fontSize: size * 0.45, fontWeight: 600, fontFamily: 'var(--font-serif)',
    }}>
      {showImage ? <img src={dataUrl} alt="" onError={() => setFailed(true)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : characterInitial(name)}
    </span>
  );
}

export function CharacterAvatar(props: Props) {
  return <Portrait key={props.dataUrl ?? ''} {...props} />;
}

function activeName() {
  const info = getActiveCharacterInfo();
  return info.id ? info.name.trim() || info.id : '';
}

export function ActiveCharacterAvatar(props: Omit<Props, 'name'>) {
  const name = useSyncExternalStore(subscribeActiveCharacter, activeName, activeName);
  return <CharacterAvatar {...props} name={name} dataUrl={name ? props.dataUrl : null} />;
}
