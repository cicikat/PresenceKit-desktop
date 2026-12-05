import { Icon } from '../../../shared/ui/UIKit';
import { useI18n } from '../../../shared/i18n';

export type OtherAction = 'archive' | 'spec' | 'group' | 'status';
const ENTRIES: ReadonlyArray<{ action: OtherAction; icon: string }> = [
  { action: 'group', icon: 'chat' },
  { action: 'archive', icon: 'diary' },
  { action: 'status', icon: 'heart' },
  { action: 'spec', icon: 'spec' },
];

export function OtherEntries({ onAction }: {
  onAction: (action: OtherAction) => void;
}) {
  const { t } = useI18n();
  return <div className="everyday-other-entries">
    {ENTRIES.map(({ action, icon }) => {
      return <button type="button" key={action} onClick={() => onAction(action)}>
        <span className="everyday-other-icon"><Icon name={icon} size={18} /></span>
        <span><strong>{t(`v5.other.${action}` as any)}</strong>
          <small>{t(`v5.other.${action}Hint` as any)}</small></span>
        <span aria-hidden="true">↗</span>
      </button>;
    })}
  </div>;
}
