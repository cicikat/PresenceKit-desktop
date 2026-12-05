import '../../../shared/theme/private-space.css';
import { useI18n } from '../../../shared/i18n';
import { loadTodayMoments } from '../../../shared/api/privateSpace';
import { usePrivateSpaceRead } from '../../../shared/api/usePrivateSpaceRead';
import type { FlowPresenter } from '../../../shared/design-mod/presenters/types';
import { DesignAwareRegion } from '../../../shared/design-mod/regions';

/** Keeps the Design Mod surface ids; the official feed reads real server events only. */
export function SubFlow(_props: { presenter: FlowPresenter }) {
  const { language, t } = useI18n();
  const read = usePrivateSpaceRead(loadTodayMoments, 30_000);
  const moments = read.data?.moments ?? [];
  const date = read.data?.date ? new Date(read.data.date + 'T12:00:00').toLocaleDateString(language, { month: 'short', day: '2-digit' }) : '';
  return <div className="today-moments" data-sidebar-capability="flow">
    <DesignAwareRegion id="chat.sidebar.flow.timeline"><div className="today-moments-feed">
      <div className="today-moments-date">{date ? date + ' · ' : ''}{t('private.moments.today')}</div>
      {read.loading && <p className="private-memory-empty" role="status">{t('private.moments.loading')}</p>}
      {read.error && <p className="private-memory-empty" role="status">{t('private.moments.failed')} <button type="button" onClick={read.refresh}>{t('common.retry')}</button></p>}
      {!read.loading && !read.error && !moments.length && <p className="private-memory-empty">{t('private.moments.empty')}</p>}
      {moments.map((moment, index) => <article className="today-moment" key={moment.kind + ':' + moment.ref + ':' + index}>
        <time dateTime={new Date(moment.at).toISOString()}>{new Date(moment.at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}</time>
        <div className="today-moment-copy"><strong>{moment.title}</strong><p>{moment.summary}</p><small>{t(('private.moments.source.' + moment.kind) as any)}</small></div>
      </article>)}
    </div></DesignAwareRegion>
    <DesignAwareRegion id="chat.sidebar.flow.now">{moments[0]?.summary && <blockquote className="today-moments-quote">{moments[0].summary}</blockquote>}</DesignAwareRegion>
  </div>;
}
