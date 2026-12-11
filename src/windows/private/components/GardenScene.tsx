import { useState } from 'react';
import { usePresenterSnapshot } from '../../../shared/design-mod/presenters/react';
import type { GardenPresenter } from '../../../shared/design-mod/presenters/types';
import { useI18n } from '../../../shared/i18n';

/** Prototype decoration; flower stages and counts still come from the live presenter. */
export function GardenScene({ presenter }: { presenter: GardenPresenter }) {
  const { t } = useI18n();
  const snapshot = usePresenterSnapshot(presenter, 'official.private.garden');
  const [selected, setSelected] = useState<string | null>(null);
  const data = snapshot.garden;
  const slots = data?.slots ?? [];
  const current = slots.find(slot => slot.slot_key === selected) ?? slots[0];
  const progress = Math.round(Math.max(0, Math.min(1, current?.stage_progress ?? 0)) * 100);
  const stages = { seed: 'v5.garden.seed', sprout: 'v5.garden.sprout', budding: 'v5.garden.budding', bloom: 'v5.private.garden.bloom' } as const;

  return <section className="everyday-garden">
    <div className="everyday-garden-heading">
      <small>{t('v5.garden.kicker')}</small>
      <h2>{t('v5.private.section.garden')}</h2>
      <span>{t('v5.private.garden.harvest')} {data?.harvest_count ?? 0} · {t('v5.private.garden.vase')} {data?.vase_count ?? 0}</span>
    </div>
    <div className="everyday-garden-bottom">
      <div className="everyday-garden-topline">
        <strong>{current?.name ?? t('v5.private.section.garden')}</strong>
        <button type="button" onClick={presenter.commands.refresh} aria-label={t('common.refresh')}>↻</button>
      </div>
      <p>{snapshot.loading && !data ? t('common.loading') : snapshot.error && !data ? t('v5.garden.unavailable') : t('v5.private.garden.summary')}</p>
      {current && <div className="everyday-garden-growth">
        <span>{t(stages[current.stage as keyof typeof stages] ?? 'v5.garden.growing')}</span>
        <progress value={progress} max={100} aria-label={current.name} />
        <span>{progress}%</span>
      </div>}
      <div className="everyday-garden-flowers">
        {slots.map(slot => <button type="button" key={slot.slot_key} aria-pressed={slot === current} onClick={() => setSelected(slot.slot_key)}>{slot.name}</button>)}
      </div>
      {!snapshot.loading && !snapshot.error && !current && <p>{t('v5.private.garden.empty')}</p>}
    </div>
  </section>;
}
