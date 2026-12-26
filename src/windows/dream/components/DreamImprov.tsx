import { useEffect, useState } from 'react';
import { improvRequest, improvSettings, type ImprovPreview } from '../../../shared/api/rpgImprov';
import type { RpgParty } from '../../../shared/api/dream-types';
import { useI18n } from '../../../shared/i18n';
import { improvMessages } from '../../../shared/i18n/improvMessages';
import { PartyWizard } from './DreamParty';

export function DreamImprov({ name, back, enter }: {
  name: string; back: () => void; enter: (party: RpgParty, id: string) => void;
}) {
  const m = improvMessages[useI18n().language];
  const [saved, setSaved] = useState<ImprovPreview[]>();
  const [draft, setDraft] = useState<ImprovPreview>();
  const [selected, select] = useState<ImprovPreview>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [theme, setTheme] = useState('');
  const [difficulty, setDifficulty] = useState('normal');
  const [minutes, setMinutes] = useState(60);
  const [exclude, setExclude] = useState('');
  const settings = improvSettings(theme, difficulty, minutes, exclude);
  useEffect(() => {
    let alive = true;
    improvRequest({ op: 'list' }).then(items => { if (alive) setSaved(items); })
      .catch(() => { if (alive) setFailed(true); })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, []);

  const apply = async (op: 'generate' | 'cancel' | 'confirm') => {
    const request = op === 'generate' ? settings : draft && { op, id: draft.id };
    if (!request || !saved || busy) return;
    setBusy(true); setFailed(false);
    try {
      const [item] = await improvRequest(request);
      if (op === 'confirm') select(item);
      setDraft(op === 'generate' ? item : undefined);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };
  const preview = selected ?? draft;
  return <>
    <button type="button" onClick={back} disabled={!!saved && busy}>{m.back}</button>
    {busy && <span role="status">{m.busy}</span>}
    {failed && <div role="alert">{saved ? m.failed : m.unavailable}</div>}
    {preview ? <>
      <div style={{ overflowWrap: 'anywhere' }}><strong>{preview.title}</strong><p>{preview.summary}</p></div>
      {selected ? <PartyWizard points={9} rules={{ version: 1, id: 'd20' }} name={name}
        onEnter={party => enter(party, selected.id)}/> : <div>
        <small>{m.draft}</small>
        <div>
          <button type="button" disabled={busy} onClick={() => void apply('cancel')}>{m.cancel}</button>
          <button type="button" disabled={busy} onClick={() => void apply('confirm')}>{m.confirm}</button>
        </div>
      </div>}
    </> : saved && <>
      <fieldset className="dream-party" disabled={busy} style={{ display: 'grid', gap: 10, border: 0 }}>
        <label>{m.theme} <input value={theme} onChange={e => setTheme(e.target.value)}/></label>
        <div>
          <label>{m.difficulty} <select value={difficulty} onChange={e => setDifficulty(e.target.value)}>
            {['easy','normal','hard'].map(value => <option key={value} value={value}>{m[value]}</option>)}
          </select></label>
          <label>{m.minutes} <select value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
            {[30,60,90].map(n => <option key={n}>{n}</option>)}
          </select></label>
        </div>
        <label>{m.exclude} <input value={exclude} onChange={e => setExclude(e.target.value)}/></label>
        <small>{m.limit}</small>
        <button type="button" disabled={!settings} onClick={() => void apply('generate')}>{m.generate}</button>
      </fieldset>
      {!!saved.length && <section><strong>{m.saved}</strong>
        {saved.map(item => <div key={item.id}><button type="button" disabled={busy}
          onClick={() => { setFailed(false); select(item); }}>{item.title}</button></div>)}
      </section>}
    </>}
  </>;
}
