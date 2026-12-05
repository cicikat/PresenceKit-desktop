import { useEffect, useRef, useState } from 'react';
import { avatarStore } from '../../../shared/avatars/store';
import { getActiveCharacterName, subscribeActiveCharacter } from '../../../shared/activeCharacter';
import { useI18n } from '../../../shared/i18n';
import { CoverCropDialog } from './CoverCropDialog';

export function PrivateCover({ characterAvatarDataUrl }: { characterAvatarDataUrl: string | null }) {
  const { t } = useI18n();
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(getActiveCharacterName);
  const [cover, setCover] = useState(() => avatarStore.get().privateCover?.dataUrl);
  const [source, setSource] = useState<string | null>(null), [error, setError] = useState(false);
  useEffect(() => subscribeActiveCharacter(() => setName(getActiveCharacterName())), []);
  useEffect(() => avatarStore.subscribe(value => setCover(value.privateCover?.dataUrl)), []);
  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);
  return <>
    <button type="button" className="private-memory-hero" onClick={() => file.current?.click()} aria-label={t('private.cover.change')} title={t('private.cover.change')} style={{ backgroundImage: `linear-gradient(90deg, #26392ddd, #26392d44), url("${cover || '/images/everyday-life/private-cover.jpg'}")` }}>
      <span className="private-memory-avatar" style={{ backgroundImage: characterAvatarDataUrl ? `url("${characterAvatarDataUrl}")` : undefined }}>{characterAvatarDataUrl ? '' : Array.from(name)[0]}</span>
      <span className="private-memory-hero-copy"><small>{t('v5.private.kicker')}</small><span className="private-memory-hero-title">{t('private.hero.title').replace('{name}', name)}</span><span>{t('private.hero.description')}</span></span>
      <span className="private-cover-edit">{t('private.cover.change')}</span>
    </button>
    <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => {
      const selected = event.target.files?.[0]; event.target.value = '';
      if (!selected) return;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(selected.type) || selected.size > 20 * 1024 * 1024) { setError(true); return; }
      setError(false); setSource(URL.createObjectURL(selected));
    }} />
    {error && <p role="alert" className="private-inline-error">{t('private.cover.invalid')}</p>}
    {source && <CoverCropDialog src={source} onClose={() => setSource(null)} onSave={blob => avatarStore.setPrivateCover(blob)} />}
  </>;
}
