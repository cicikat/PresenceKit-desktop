import { useEffect, useState } from 'react';
import type { DreamArchiveMetadata } from '../../../shared/api/dream-types';
import { decideRecall, previewRecall, type RecallPreview } from '../../../shared/api/dreamRecall';
import { useI18n } from '../../../shared/i18n';

export function DreamRecallAccess({ item }: { item: DreamArchiveMetadata }) {
  const { t } = useI18n();
  const [value, setValue] = useState<RecallPreview | null>();
  const [confirmed, setConfirmed] = useState(false);
  const [epoch, reload] = useState(0);
  useEffect(() => {
    let current = true;
    setConfirmed(false);
    setValue(undefined);
    previewRecall(item).then(result => { if (current) setValue(result); })
      .catch(() => { if (current) setValue(null); });
    return () => { current = false; };
  }, [item, epoch]);

  const canRecall = value?.status === 'available';
  const button = {
    padding: '6px 12px', borderRadius: 12, border: '1px solid var(--dt-border-soft)',
    color: 'var(--dt-ink)', background: 'var(--dt-surface-2)', font: 'inherit',
  };
  async function save() {
    if (!value || (!canRecall && !confirmed)) return;
    setValue(undefined);
    try {
      await decideRecall(item, value);
      reload(v => v + 1);
    } catch {
      setValue(null);
    }
  }

  return <section aria-label={t('dreamRecall.title')} aria-live="polite" style={{
    margin: '0 14px 12px', padding: 12, display: 'grid', gap: 8, lineHeight: 1.55,
    fontSize: 'calc(12px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-2)',
    border: '1px solid var(--dt-border-soft)', borderRadius: 10, overflowWrap: 'anywhere',
  }}>
    {value === undefined ? t('dreamRecall.loading') : value === null ?
      <button type="button" style={button} onClick={() => reload(v => v + 1)}>{t('dreamRecall.error')}</button> :
      <>
        <strong>{item.char_id} · {t(canRecall ? 'dreamRecall.available' : 'dreamRecall.isolated')}</strong>
        {value.reviewable && <>
          <span>{t('dreamRecall.visible')} · {value.visible_turns}</span>
          {!canRecall && <label><input type="checkbox" checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)} /> {t('dreamRecall.confirm')}</label>}
          <button type="button" style={{ ...button, opacity: !canRecall && !confirmed ? .5 : 1 }}
            disabled={!canRecall && !confirmed} onClick={save}>
            {t(canRecall ? 'dreamRecall.revoke' : 'dreamRecall.allow')}
          </button>
        </>}
      </>}
  </section>;
}
