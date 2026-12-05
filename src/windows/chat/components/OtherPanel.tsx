import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { OtherIcon } from '../../../shared/ui/OtherIcon';
import { useI18n } from '../../../shared/i18n';
import { OtherEntries, type OtherAction } from './OtherEntries';
import { useDialogFocus } from '../../../shared/ui/useDialogFocus';

export function OtherPanel({ onClose, onAction, playModeEnabled }: {
  onClose: () => void;
  onAction: (action: OtherAction) => void;
  playModeEnabled: boolean;
}) {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useDialogFocus(true, root, onClose);
  return createPortal(<div className="everyday-other-backdrop" onClick={onClose}>
    <section ref={root} className="everyday-other-panel" role="dialog" aria-modal="true" aria-label={t('settings.category.other')} onClick={e => e.stopPropagation()}>
      <header><OtherIcon /><h2>{t('settings.category.other')}</h2>
        <button type="button" autoFocus onClick={onClose} aria-label={t('chat.control.close')}>×</button></header>
      <p>{t('v5.other.description')}</p>
      <OtherEntries onAction={onAction} playModeEnabled={playModeEnabled} />
    </section>
  </div>, document.body);
}
