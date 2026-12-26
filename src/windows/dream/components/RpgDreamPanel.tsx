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

function failureMessage(code: string) {
  switch (code) {
    case 'RPG_KP_TIMEOUT': return '主持人未及时回应，草稿已保留，可以重试。';
    case 'RPG_KP_UNAVAILABLE': return '暂时联系不上主持人，请稍后重试。';
    case 'RPG_KP_OUTPUT_INVALID': return '主持人的裁决格式有误，请重新提交。';
    case 'RPG_INVALID_SCENE_REFERENCE':
    case 'RPG_KNOWLEDGE_CONFLICT':
      return '场景不允许这次行动，请调整后再提交。';
    case 'RPG_COMMIT_UNCERTAIN':
    case 'RPG_SESSION_UNCERTAIN':
      return '暂时无法确认本轮结果，请刷新场景。';
    default: return '本轮未完成，请检查场景。';
  }
}

export function RpgDreamPanel({ disabled = false, onSettled }: { disabled?: boolean; onSettled?: () => void }) {
  const { t, language } = useI18n();
  const [active, setActive] = useState<ViewAction | null>(null);
  const [waiting, setWaiting] = useState(false);
  const viewRequest = useRef<{ id: string; action: ViewAction } | null>(null);
  const [state, setState] = useState<RpgState | null>(null);
  const [entries, setEntries] = useState<RpgTranscriptEntry[]>([]);
  const [lane, setLane] = useState<'character' | 'kp'>('character');
  const [input, setInput] = useState('');
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [correction, setCorrection] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readOnly, setReadOnly] = useState(false);

  const reload = useCallback(async (dreamId?: string) => {
    try {
      const nextState = await dreamRpgState();
      if (dreamId && nextState.dream_id !== dreamId) throw Error('场次已切换，请重新打开');
      setReadOnly(nextState.status !== 'active' || (!!nextState.session_health && nextState.session_health !== 'ok'));
      if ((nextState.views as { together?: boolean } | undefined)?.together === false) setLane('kp');
      if (pending && pending.dream_id === nextState.dream_id) {
        setInput(pending.message);
        setLane(pending.lane);
      }
      const transcript = await dreamRpgTranscript(null, 80, dreamId ?? nextState.dream_id);
      setState(nextState); setEntries(transcript.entries ?? []); setNextCursor(transcript.next_cursor ?? null); setError(transcript.partial_read ? t('dream.rpg.partialRead') : null);
      return nextState;
    } catch {
      setReadOnly(true);
      setError('场景暂时无法读取，请刷新。');
    }
  }, [t]);
  useEffect(() => { void reload(); }, [reload]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try { const page = await dreamRpgTranscript(nextCursor, 80, state?.dream_id); setEntries(current => [...current, ...(page.entries ?? [])]); setNextCursor(page.next_cursor ?? null); } catch (e) { setError(String(e)); } finally { setLoadingMore(false); }
  };

  const act = async (action: ViewAction, message: string) => {
    const previous = viewRequest.current;
    const interrupt = action === 'stop' && previous?.action === 'auto';
    if (!state?.dream_id || sending.current || (!interrupt && (previous || disabled || readOnly || pending?.dream_id === state.dream_id))) return;
    const request = { id: crypto.randomUUID(), action };
    viewRequest.current = request;
    setActive(action); setError(null); setWaiting(false);
    try {
      const response = await dreamRpgTurn({ dream_id: state.dream_id, request_id: request.id,
        expected_scene_revision: state.scene_revision, lane: 'kp', action, message });
      if (viewRequest.current !== request) return;
      await reload(state.dream_id);
      if (viewRequest.current !== request) return;
      if (response.error || response.status !== 'completed') setError(rpgViewMessages[language].failed);
      else setWaiting(action === 'stop');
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
    setBusy(true); setError(null); setNeedsConfirm(false);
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
      if (!response.error || response.status === 'partial') setInput('');
      if (response.error) {
        setError(response.status === 'partial' ? '裁决已保存，角色回应未完成。' : failureMessage(response.error));
        if (['RPG_COMMIT_UNCERTAIN', 'RPG_SESSION_UNCERTAIN', 'RPG_LEDGER_INVALID'].includes(response.error)) setReadOnly(true);
      }
    } catch (err) {
      const { status, code } = classifyHttpError(err);
      if (status && status < 500 && status !== 408 && code !== 'RPG_ROUND_BUSY' && pending === body) pending = undefined;
      if (code === 'RPG_REVISION_CONFLICT') {
        await reload(id);
        setNeedsConfirm(true);
      } else if (pending === body) {
        setError('暂未收到回执，再次发送可核对原回合。');
      } else {
        setReadOnly(['RPG_SESSION_UNCERTAIN','RPG_DREAM_ID_MISMATCH','RPG_COMMIT_UNCERTAIN'].includes(code ?? ''));
        setError('提交失败，请检查当前场景。');
      }
    } finally { sending.current = false; setBusy(false); onSettled?.(); }
  };
  const recovering = !!pending && pending.dream_id === state?.dream_id;
  const laneEntries = (name: string) => entries.filter(entry => entry.lane === name);
  const renderEntry = (entry: RpgTranscriptEntry, index: number) => <div key={String(entry.entry_id ?? index)} style={{ padding: '7px 10px', borderBottom: '1px solid var(--dt-border-soft)' }}><AssistantMarkdown normalizeActions text={String(entry.content ?? entry.text ?? '')} /></div>;
  return <div className="dream-rpg" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', minHeight: 0, flex: 1 }}>
    {state?.views !== undefined && <RpgViews key={state.dream_id} views={state.views} active={active}
      disabled={busy || disabled || recovering || readOnly} waiting={waiting} act={act}/>}
    <section><div className="mono" style={{ padding: 10 }}>{t('dream.rpg.character')}</div>{laneEntries('character').map(renderEntry)}</section>
    <section><div className="mono" style={{ padding: 10 }}>{t('dream.rpg.kp')}</div>{laneEntries('kp').map(renderEntry)}</section>
    <section><div className="mono" style={{ padding: 10 }}>{t('dream.rpg.shared')}</div>{laneEntries('shared').map(renderEntry)}</section>
    {nextCursor && <button type="button" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? t('dream.rpg.loading') : t('dream.rpg.loadMore')}</button>}
    <div style={{ gridColumn: '1 / -1', padding: 10, borderTop: '1px solid var(--dt-border-soft)' }}>
      <select value={lane} onChange={e => setLane(e.target.value as 'character' | 'kp')} disabled={busy || recovering || readOnly}><option value="character" disabled={(state?.views as { together?: boolean } | undefined)?.together === false}>Character</option><option value="kp">KP</option></select>
      <button type="button" onClick={() => setCorrection(value => !value)} disabled={busy || recovering || readOnly} style={{ marginLeft: 8 }}>{correction ? '修正中' : '修正'}</button>
      <input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void submit(); }} readOnly={recovering} disabled={busy || !!active || disabled || readOnly || !state} placeholder="提交回合" style={{ marginLeft: 8, width: '65%' }} />
      <button type="button" onClick={() => void submit()} disabled={busy || !!active || disabled || readOnly || !state || !input.trim()} style={{ marginLeft: 8 }}>{busy ? '发送中' : recovering ? '核对回合' : needsConfirm ? '确认重发' : '发送'}</button>
      {readOnly && <button type="button" onClick={() => void reload(state?.dream_id)}>刷新场景</button>}
      {error && <span className="mono" style={{ color: 'var(--dt-danger)', marginLeft: 8 }}>{error}</span>}
      {needsConfirm && <span className="mono" style={{ color: 'var(--dt-danger)', marginLeft: 8 }}>场景已变化，当前进度为第 {state?.scene_revision} 步，请确认后重新提交</span>}
    </div>
  </div>;
}
