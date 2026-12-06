import { useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import type { MemorySummary } from '../../../shared/api/privateSpace';
import { stripMarkdownSyntax } from '../../../shared/chat/chatDisplay';

export function MemorySummaries({ read }: { read: { data: MemorySummary[] | null; loading: boolean; error: boolean; refresh: () => void } }) {
  const { language, t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const items = read.data ?? [];
  return <section className="private-memory-card">
    <h3>{t('private.memories.recent')}</h3>
    {read.loading && <p className="private-memory-empty" role="status">{t('common.loading')}</p>}
    {read.error && <p className="private-memory-empty" role="status">{t('private.memories.failed')} <button type="button" onClick={read.refresh}>{t('common.retry')}</button></p>}
    {!read.loading && !read.error && !items.length && <p className="private-memory-empty">{t('private.memories.empty')}</p>}
    {items.slice(0, expanded ? 30 : 3).map(item => <article className="private-memory-item" key={item.id}>
      <button type="button" className="private-memory-summary" aria-expanded={opened === item.id} onClick={() => setOpened(value => value === item.id ? null : item.id)}><p>{stripMarkdownSyntax(item.summary)}</p></button>
      <small>{item.at > 0 ? new Date(item.at).toLocaleDateString(language, { month: 'long', day: 'numeric' }) + ' · ' : ''}{t('private.memories.summary')}</small>
    </article>)}
    {items.length > 3 && <button type="button" className="private-memory-more" onClick={() => setExpanded(value => !value)}>{t(expanded ? 'private.memories.less' : 'private.memories.more')}</button>}
  </section>;
}
