import { useState, useCallback } from 'react';
import Cropper from 'react-easy-crop';
import { useI18n } from '../../../shared/i18n';
import { cropImageToBlob } from '../../../shared/images/cropImageToBlob';

export function AvatarCropper({
  imageSrc,
  onConfirm,
  onCancel,
  error,
}: {
  imageSrc: string;
  onConfirm: (blob: Blob) => void | Promise<void>;
  onCancel: () => void;
  error?: string | null;
}) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null);
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const message = invalid ? t('localImage.invalid') : saveFailed ? t('localImage.saveFailed') : error;

  const onCropComplete = useCallback((_: any, areaPixels: any) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  const handleConfirm = async () => {
    if (!croppedAreaPixels || confirming || invalid) return;
    setSaveFailed(false);
    setConfirming(true);
    try {
      const blob = await cropImageToBlob(imageSrc, croppedAreaPixels, 256, 256);
      await onConfirm(blob);
    } catch {
      setSaveFailed(true);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="avatar-cropper">
      <div className="avatar-cropper__panel">
        <div style={{
          padding: '14px 20px', borderBottom: '1px solid var(--paper-edge)',
          background: 'var(--paper-2)', display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <div className="serif" style={{ fontSize: 15, fontWeight: 600 }}>裁剪头像</div>
          <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.4 }}>256 × 256 · ROUND</div>
        </div>
        <div className="avatar-cropper__stage">
          <Cropper
            disableAutomaticStylesInjection
            image={imageSrc}
            mediaProps={{ onError: () => setInvalid(true) }}
            crop={crop}
            zoom={zoom}
            aspect={1}
            cropShape="round"
            showGrid={false}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onCropComplete}
          />
        </div>
        <div className="avatar-cropper__footer">
          <div className="avatar-cropper__zoom">
            <span className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2 }}>缩放</span>
            <input
              type="range" min={1} max={3} step={0.01}
              value={zoom}
              onChange={e => setZoom(Number(e.target.value))}
              style={{ flex: 1 }}
            />
          </div>
          {message && (
            <div role="alert" className="mono" style={{ color: 'var(--danger)', fontSize: 9.5, letterSpacing: 0.8 }}>
              {message}
            </div>
          )}
          <div className="avatar-cropper__actions">
            <button disabled={confirming} onClick={onCancel} style={{
              minHeight: 40, padding: '8px 20px', borderRadius: 4, fontSize: 12.5,
              background: 'var(--paper)', border: '1px solid var(--paper-edge)',
              color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit',
            }}>取消</button>
            <button onClick={handleConfirm} disabled={confirming || invalid || !croppedAreaPixels} style={{
              minHeight: 40, padding: '8px 20px', borderRadius: 4, fontSize: 12.5,
              background: confirming ? 'var(--paper-3)' : 'var(--ink)',
              border: 'none',
              color: confirming ? 'var(--ink-3)' : 'var(--paper)',
              cursor: confirming ? 'wait' : 'pointer',
              fontFamily: 'inherit', fontWeight: 600,
              transition: 'all 0.15s',
            }}>{confirming ? '处理中…' : '确认'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
