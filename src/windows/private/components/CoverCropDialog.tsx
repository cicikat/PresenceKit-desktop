import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Cropper from 'react-easy-crop';
import { cropImageToBlob, type PixelCrop } from '../../../shared/images/cropImageToBlob';
import { useI18n } from '../../../shared/i18n';
import { useDialogFocus } from '../../../shared/ui/useDialogFocus';

export function CoverCropDialog({ src, onSave, onClose }: { src: string; onSave: (blob: Blob) => Promise<void>; onClose: () => void }) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<PixelCrop | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const close = () => { if (!busy) onClose(); };
  useDialogFocus(true, root, close);
  const confirm = async () => {
    if (!area || busy) return;
    setBusy(true); setFailed(false);
    try { await onSave(await cropImageToBlob(src, area, 1800, 300)); onClose(); }
    catch { setFailed(true); setBusy(false); }
  };
  return createPortal(<div className="private-cover-overlay" onClick={close}>
    <div ref={root} className="private-cover-dialog" role="dialog" aria-modal="true" aria-label={t('private.cover.crop')} onClick={event => event.stopPropagation()}>
      <header><h2>{t('private.cover.crop')}</h2><button type="button" disabled={busy} onClick={close} aria-label={t('chat.control.close')}>×</button></header>
      <p>{t('private.cover.cropHint')}</p>
      <div className="private-cover-crop-stage">
        <Cropper disableAutomaticStylesInjection image={src} mediaProps={{ onError: () => setInvalid(true) }} crop={crop} zoom={zoom} aspect={6} showGrid onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={(_, pixels) => setArea(pixels)} />
      </div>
      {(failed || invalid) && <p role="alert">{t(invalid ? 'localImage.invalid' : 'private.cover.failed')}</p>}
      <footer>
        <label>{t('private.cover.zoom')}<input aria-label={t('private.cover.zoom')} type="range" min={1} max={4} step={0.01} value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label>
        <button type="button" disabled={busy} onClick={close}>{t('chat.control.cancel')}</button>
        <button type="button" className="is-primary" disabled={busy || invalid || !area} onClick={() => void confirm()}>{t(busy ? 'private.cover.saving' : 'private.cover.confirm')}</button>
      </footer>
    </div>
  </div>, document.body);
}
