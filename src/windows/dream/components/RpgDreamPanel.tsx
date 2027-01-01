import { channels, accepted, rolled, failureKey, type Lane, type DraftKey } from './rpgTable';
import { rpgTableMessages } from '../../../shared/i18n/rpgTableMessages';
import { sendKey } from '../dreamReader';
import './rpgTable.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { dreamRpgState, dreamRpgTranscript, dreamRpgTurn, dreamRpgCorrection } from '../../../shared/api/dream';
import type { RpgState, RpgTranscriptEntry } from '../../../shared/api/dream-types';
import { useI18n } from '../../../shared/i18n';
import { classifyHttpError } from '../../../shared/api/httpError';
import { RpgViews, type ViewAction } from './RpgViews';
import { rpgViewMessages } from '../../../shared/i18n/rpgViewMessages';
import { AssistantMarkdown } from '../../../shared/chat/AssistantMarkdown';

type Turn = { dream_id: string; request_id: string; lane: 'character' | 'kp'; message: string; expected_scene_revision: number };
// Keep only the unacknowledged turn in memory across panel remounts.
let pending: Turn | undefined;

export function RpgDreamPanel({ suggestion, suggestionRevision, openingPending, session, disabled = false, onSettled }: { suggestion?:string; suggestionRevision?:number; openingPending?:boolean; session?: string; disabled?: boolean; onSettled?: () => void }) {
  const { t, language } = useI18n();
  const [active, setActive] = useState<ViewAction | null>(null);
  const [waiting, setWaiting] = useState(false);
  const viewRequest = useRef<{ id: string; action: ViewAction } | null>(null);
  const [state, setState] = useState<RpgState | null>(null);
  const [entries, setEntries] = useState<RpgTranscriptEntry[]>([]);
  const [lane, setLane] = useState<'character' | 'kp'>('character');
  const m = rpgTableMessages[language];
  const [drawer,setDrawer] = useState(false);
  const [dice,setDice] = useState(0);
  const [animate,setAnimate] = useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [corrected,setCorrected] = useState(false);
  const [drafts,setDrafts] = useState({character:'',kp:'',correction:''});
  const read = useRef(0);
  useEffect(()=>{
    if (!dice) return;
    const timer = window.setTimeout(()=>setDice(0),6000);
    return ()=>window.clearTimeout(timer);
  },[dice]);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [correction, setCorrection] = useState(false);
  const channel:DraftKey = correction ? 'correction' : lane;
  const input = drafts[channel];
  const candidate = !correction && !busy && state?.scene_revision === suggestionRevision ? suggestion : undefined;
  const setInput = (value:string) => setDrafts(old=>({...old,[channel]:value}));
  const [conflict,setConflict] = useState<DraftKey>();
  const needsConfirm = conflict === channel;
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readOnly, setReadOnly] = useState(false);

  const reload = useCallback(async (dreamId?: string) => {
    const request = ++read.current;
    try {
      const nextState = await dreamRpgState();
      if (read.current !== request) return;
      if ((session && nextState.dream_id !== session) || (dreamId && nextState.dream_id !== dreamId)) throw Error('场次已切换，请重新打开');
      setReadOnly(nextState.status !== 'active' || (!!nextState.session_health && nextState.session_health !== 'ok'));
      if ((nextState.views as { together?: boolean } | undefined)?.together === false) setLane('kp');
      if (pending && pending.dream_id === nextState.dream_id) {
        const saved=pending;
        setDrafts(old=>({...old,[saved.lane]:saved.message}));
        setLane(pending.lane);
      }
      const transcript = await dreamRpgTranscript(null, 80, dreamId ?? nextState.dream_id);
      if (read.current !== request) return;
      setState(nextState); setEntries(transcript.entries ?? []); setNextCursor(transcript.next_cursor ?? null); setError(transcript.partial_read ? t('dream.rpg.partialRead') : null);
      return nextState;
    } catch {
      if (read.current !== request) return;
      setReadOnly(true);
      setError(m.unavailable);
    }
  }, [t,m,session]);
  useEffect(() => { void reload(); return ()=>{ read.current++; viewRequest.current=null; }; }, [reload,openingPending]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    const request = read.current;
    setLoadingMore(true);
    try { const page = await dreamRpgTranscript(nextCursor, 80, state?.dream_id); if (read.current !== request) return; setEntries(current => [...(page.entries ?? []), ...current]); setNextCursor(page.next_cursor ?? null); } catch { if (request === read.current) setError(m.more); } finally { setLoadingMore(false); }
  };

  const act = async (action: ViewAction, message: string) => {
    const previous = viewRequest.current;
    const interrupt = action === 'stop' && previous?.action === 'auto';
    if (!state?.dream_id || sending.current || (!interrupt && (previous || disabled || readOnly || pending?.dream_id === state.dream_id))) return;
    const request = { id: crypto.randomUUID(), action };
    viewRequest.current = request;
    setActive(action); setDice(0); setCorrected(false); setError(null); setWaiting(false);
    try {
      const response = await dreamRpgTurn({ dream_id: state.dream_id, request_id: request.id,
        expected_scene_revision: state.scene_revision, lane: 'kp', action, message });
      if (viewRequest.current !== request) return;
      await reload(state.dream_id);
      if (viewRequest.current !== request) return;
      if (response.error || response.status !== 'completed') setError(rpgViewMessages[language].failed);
      else {
        setWaiting(action === 'stop');
        if (animate && rolled(response)) setDice(Date.now());
      }
    } catch {
      if (viewRequest.current !== request) return;
      await reload(state.dream_id);
      if (viewRequest.current === request) setError(rpgViewMessages[language].failed);
    } finally {
      if (viewRequest.current === request) {
        viewRequest.current = null;
        setActive(null);
        onSettled?.();
      }
    }
  };

  const submit = async () => {
    const text = input.trim();
    if (!text || viewRequest.current || sending.current || disabled || readOnly || !state?.dream_id) return;
    sending.current = true;
    setWaiting(false);
    setBusy(true); setError(null); setCorrected(false); setDice(0);
    if (needsConfirm) setConflict(undefined);
    const id = state.dream_id;
    const previous = pending?.dream_id === id ? pending : undefined;
    const body = previous ?? { dream_id: id, request_id: crypto.randomUUID(), lane, message: text,
      expected_scene_revision: state.scene_revision! };
    try {
      let response;
      if (correction && !previous) {
        response = await dreamRpgCorrection({ dream_id: id, request_id: body.request_id, operation: 'clarify',
          target_round_id: state.active_round_id ?? 'round_' + state.scene_revision, text, reason: '',
          expected_scene_revision: body.expected_scene_revision });
      } else {
        pending = body;
        try {
          response = await dreamRpgTurn(body);
        } catch (err) {
          const { status, code } = classifyHttpError(err);
          if (status && status < 500 && status !== 408 && code !== 'RPG_ROUND_BUSY') throw err;
          // Only a resolution confirms a commit. Replay the original ID to read its receipt.
          const page = await dreamRpgTranscript(null, 80, id);
          const committed = page.entries.some(row =>
            row.correlation_id === body.request_id && row.kind === 'resolution');
          if (!committed) await new Promise(resolve => setTimeout(resolve, 500));
          response = await dreamRpgTurn(body);
        }
        if (pending === body) pending = undefined;
      }
      await reload(id);
      if (accepted(response, correction)) {
        setInput('');
        if (correction) { setCorrection(false); setCorrected(true); }
        if (animate && rolled(response)) setDice(Date.now());
        if (response.status === 'partial') setError(m.partial);
      } else {
        setError(m[failureKey(response.error || '')]);
        if (['RPG_COMMIT_UNCERTAIN', 'RPG_SESSION_UNCERTAIN', 'RPG_LEDGER_INVALID'].includes(response.error || '')) setReadOnly(true);
      }
    } catch (err) {
      const { status, code } = classifyHttpError(err);
      if (status && status < 500 && status !== 408 && code !== 'RPG_ROUND_BUSY' && pending === body) pending = undefined;
      if (code === 'RPG_REVISION_CONFLICT') {
        await reload(id);
        setConflict(channel);
      } else if (pending === body) {
        setError(m.uncertain);
      } else {
        setReadOnly(['RPG_SESSION_UNCERTAIN','RPG_DREAM_ID_MISMATCH','RPG_COMMIT_UNCERTAIN'].includes(code ?? ''));
        setError(m[failureKey(code || '')]);
      }
    } finally { sending.current = false; setBusy(false); onSettled?.(); }
  };
  const recovering = !!pending && pending.dream_id === state?.dream_id;
  const {publicRows,privateRows} = channels(entries,lane);
  const renderEntry = (entry:RpgTranscriptEntry,index:number) =>
    <div key={String(entry.entry_id ?? index)} style={{padding:'7px 10px',borderBottom:'1px solid var(--dt-border-soft)'}}>
      <AssistantMarkdown normalizeActions text={String(entry.content ?? entry.text ?? '')}/>
    </div>;
  const locked = busy || !!active || disabled || readOnly || !state;
  return <div className="dream-rpg" data-drawer={drawer?'open':'closed'}>
    <button className="dream-rpg__drawer" type="button" aria-expanded={drawer}
      onClick={()=>setDrawer(!drawer)}>{drawer?m.close:m.tools}</button>
    <div className="dream-rpg__tools">
      {state?.views !== undefined && <RpgViews key={state.dream_id} views={state.views} active={active}
        disabled={busy || disabled || recovering || readOnly} waiting={waiting} act={act}/>}
    </div>
    <section className="dream-rpg__public" aria-label={m.shared}>
      <header className="dream-rpg__toolbar"><strong>{m.shared}</strong>
        <button type="button" onClick={()=>{setAnimate(!animate);setDice(0);}}>{animate?m.still:m.animate}</button>
        {dice!==0 && <button type="button" onClick={()=>setDice(0)}>
          <span aria-hidden className="dream-rpg__die">◇</span> {m.skip}
        </button>}
        {nextCursor && <button type="button" onClick={()=>void loadMore()} disabled={loadingMore}>
          {loadingMore?t('dream.rpg.loading'):t('dream.rpg.loadMore')}
        </button>}
      </header>
      {publicRows.map(renderEntry)}
    </section>
    <section className="dream-rpg__log" key={lane} aria-label={m.journal}>
      <header className="dream-rpg__toolbar"><strong>{m.journal} · {m[lane]}</strong></header>
      {privateRows.map(renderEntry)}
    </section>
    <div className="dream-rpg__composer">
      <select aria-label={m.recipient} value={lane} onChange={e=>setLane(e.target.value as Lane)}
        disabled={busy || !!active || recovering || correction}>
        <option value="character" disabled={(state?.views as {together?:boolean}|undefined)?.together===false}>{m.character}</option>
        <option value="kp">{m.kp}</option>
      </select>
      <button type="button" onClick={()=>{setCorrection(!correction);setCorrected(false);}} disabled={locked||recovering}>
        {correction?m.editing:m.edit}
      </button>
      <strong className="dream-rpg__recipient">{correction?m.clarify:lane==='kp'?m.kp:m.recipient}</strong>
      <input value={input} onChange={e=>setInput(e.target.value)}
        onKeyDown={e=>{if(sendKey(e.nativeEvent)){e.preventDefault();if(!input && candidate) setInput(candidate); else void submit();}}}
        readOnly={recovering} disabled={locked} placeholder={candidate || m.submit}/>
      <button type="button" onClick={()=>void submit()} disabled={locked||!input.trim()}>
        {busy?m.sending:recovering?m.check:needsConfirm?m.resend:error&&input.trim()?m.retry:m.send}
      </button>
      {readOnly && <button type="button" onClick={()=>void reload(state?.dream_id)}>{m.refresh}</button>}
      {(busy || active || corrected) && <span role="status">{busy||active?m.pending:m.corrected}</span>}
      {(error || needsConfirm) && <div role="alert" className="dream-rpg__feedback">{error || m.changed}</div>}
    </div>
  </div>;
}
