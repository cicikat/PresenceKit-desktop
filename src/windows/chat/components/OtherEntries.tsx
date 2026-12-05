import { Icon } from '../../../shared/ui/UIKit';
import { useI18n } from '../../../shared/i18n';

export type OtherAction = 'archive' | 'spec' | 'group' | 'toy' | 'status';
const ENTRIES: ReadonlyArray<{ action: OtherAction; icon: string }> = [
  { action: 'group', icon: 'chat' },
  { action: 'archive', icon: 'diary' },
  { action: 'status', icon: 'heart' },
  { action: 'toy', icon: 'pet' },
  { action: 'spec', icon: 'spec' },
];

export function OtherEntries({ onAction, playModeEnabled }: {
  onAction: (action: OtherAction) => void;
  playModeEnabled: boolean;
}) {
  const { t } = useI18n();
  return <div className="everyday-other-entries">
    {ENTRIES.map(({ action, icon }) => {
      const disabled = action === 'toy' && !playModeEnabled;
      return <button type="button" key={action} disabled={disabled} onClick={() => onAction(action)}>
        <span className="everyday-other-icon"><Icon name={icon} size={18} /></span>
        <span><strong>{t(`v5.other.${action}` as any)}</strong>
          <small>{t((disabled ? 'v5.other.toyDisabledHint' : `v5.other.${action}Hint`) as any)}</small></span>
        <span aria-hidden="true">↗</span>
      </button>;
    })}
  </div>;
}
