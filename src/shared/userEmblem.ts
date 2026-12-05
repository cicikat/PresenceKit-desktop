import { getUIPref, setUIPref } from './uiPreferences';

/** v5 personal emblem (Ribbon top-left). Persisted through uiPreferences:
 * the user's own display name plus an optional custom image (data URL).
 * No character name is ever hardcoded here — this is the *user's* emblem. */
export interface UserEmblem {
  name: string;
  imageDataUrl: string | null;
}

const NAME_KEY = 'user.displayName';
const IMAGE_KEY = 'user.emblemImage';

export function getUserEmblem(): UserEmblem {
  return {
    name: getUIPref<string>(NAME_KEY, ''),
    imageDataUrl: getUIPref<string | null>(IMAGE_KEY, null),
  };
}

export function setUserEmblemName(name: string): void {
  setUIPref(NAME_KEY, name);
}

export function setUserEmblemImage(dataUrl: string | null): void {
  setUIPref(IMAGE_KEY, dataUrl);
}

/** First visible character of the name, or the documented fallback. */
export function emblemInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'P';
  return Array.from(trimmed)[0] ?? 'P';
}
