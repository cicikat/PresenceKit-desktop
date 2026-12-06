import { useId, useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import type { ToolActivity } from '../../../shared/api/toolActivity';
import { toolGroupStatus } from '../toolGroupStatus';
import './ToolActivityChain.css';

export function ToolActivityChain({ items }: { items: ToolActivity[] }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(true);
  const listId = useId();
  if (!items.length) return null;
  const status = toolGroupStatus(items);
  return <section className="tool-timeline" aria-label={t('tools.chain')}>
    <button type="button" className="tool-timeline-toggle" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}>
      <span className={`tool-timeline-dot tool-timeline-dot--${status}`} role="img" aria-label={t(`tools.${status}`)} />
      <span>{t('tools.chainCount').replace('{n}', String(items.length))}</span>
      <span className="tool-timeline-chevron" aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
    </button>
    <ol id={listId} className="tool-timeline-list" hidden={!expanded}>
      {items.map(item => <li key={item.event_id} className="tool-timeline-item">
        <span className={`tool-timeline-dot tool-timeline-dot--${item.status}`} role="img" aria-label={t(`tools.${item.status}`)} />
        <span className="tool-timeline-name">{typeof item.summary === 'string' && item.summary.trim() ? item.summary.trim().slice(0, 200) : item.tool_name}</span>
        <span className="tool-timeline-status">{t(`tools.${item.status}`)}</span>
      </li>)}
    </ol>
  </section>;
}