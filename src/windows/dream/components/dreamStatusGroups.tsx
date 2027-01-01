import { type DreamBackgroundAsset } from '../../../shared/avatars/store';
export function BackgroundImportCard({
  label,
  background,
  saving,
  disabled,
  onImport,
  onClear,
}: {
  label: string;
  background: DreamBackgroundAsset;
  saving: boolean;
  disabled: boolean;
  onImport: () => void;
  onClear: () => void;
}) {
  return (
    <div className="dream-prefs__background-card">
      <div className="dream-prefs__background-label">{label}</div>
      <div
        className={`dream-prefs__background-preview${background.dataUrl ? ' has-image' : ''}`}
        style={background.dataUrl ? { backgroundImage: `url("${background.dataUrl}")` } : undefined}
      >
        {!background.dataUrl && <span>尚未导入背景</span>}
      </div>
      <div className="dream-prefs__background-actions">
        <button type="button" onClick={onImport} disabled={disabled}>
          {saving ? '保存中…' : '导入并裁切'}
        </button>
        {background.dataUrl && (
          <button type="button" onClick={onClear} disabled={disabled}>移除背景</button>
        )}
      </div>
    </div>
  );
}
