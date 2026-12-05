import { useState, useEffect, useCallback, useRef, type CSSProperties } from 'react';
import { dreamEnter, dreamExit, dreamWake, dreamResume, dreamGroupEnter, dreamGroupExit, dreamGetArchive } from '../../shared/api/dream';
import { useDreamState } from './hooks/useDreamState';
import { useDreamChat } from './hooks/useDreamChat';
import { useGroupDreamChat } from './hooks/useGroupDreamChat';
import { DreamSidebar } from './components/DreamSidebar';
import { DreamStatusSidebar } from './components/DreamStatusSidebar';
import { DreamPrefsPane } from './components/DreamPrefsPane';
import { DreamHelpPanel } from './components/DreamHelpPanel';
import { DreamReplaySidebar } from './components/DreamReplaySidebar';
import { DreamReplayTranscript } from './components/DreamReplayTranscript';
import { DreamTextStage } from './components/DreamTextStage';
import { DreamLive2DStage } from './components/DreamLive2DStage';
import { DreamFutureStage } from './components/DreamFutureStage';
import { isDreamPresentationMode, type DreamPresentationMode } from './dreamPresentation';
import { isCurrentReplayRequest } from './replaySelection';
import { SubHiddenStatePanel } from './components/SubHiddenStatePanel';
import { classifyHttpError } from '../../shared/api/httpError';
import { getUIPref, setUIPref } from '../../shared/uiPreferences';
import { avatarStore } from '../../shared/avatars/store';
import type { DreamArchiveDetailResponse, DreamArchiveMetadata, DreamEntryMode } from '../../shared/api/dream-types';
import { getActiveCharacterName } from '../../shared/activeCharacter';
import {
  dreamFontFamily,
  dreamFontUrl,
  loadDreamAppearance,
  saveDreamAppearance,
  type DreamAppearance,
} from '../../shared/dreamAppearance';
import '../../shared/dream/DreamTokens.css';
import { useI18n } from '../../shared/i18n';
import { shouldAutoCloseDream, type ObservedDreamStatus } from './dreamCloseTransition';
import { isConfirmedDreamClose, isDreamResumeSuccess } from './dreamWakeTransition';

type WindowPhase = 'loading' | 'ready' | 'entering' | 'active' | 'ended';
type DreamSideTab = 'flow' | 'status' | 'subconscious' | 'replay';
type DreamModal = 'prefs' | 'help' | null;
type DreamTone = 'day' | 'night';

interface DreamWindowProps {
  mode?: 'single' | 'group';
  groupId?: string | null;
  groupRoster?: Record<string, { label: string; avatarDataUrl: string | null }>;
  characterAvatarDataUrl?: string | null;
  onClose: () => void;
}

export function DreamWindow({ mode = 'single', groupId = null, groupRoster = {}, characterAvatarDataUrl = null, onClose }: DreamWindowProps) {
  const { t } = useI18n();
  const groupMode = mode === 'group' && !!groupId;
  const { dreamState, stateError, refresh: refreshState } = useDreamState(mode, groupId);
  const [phase, setPhase] = useState<WindowPhase>('loading');
  const [phaseError, setPhaseError] = useState<string | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [sideTab, setSideTab] = useState<DreamSideTab>('flow');
  const [openModal, setOpenModal] = useState<DreamModal>(null);
  const [tone, setTone] = useState<DreamTone>(() => getUIPref('dream.tone', 'night'));
  const [entryMode, setEntryMode] = useState<DreamEntryMode>(() => getUIPref<DreamEntryMode>('dream.entryMode', 'sandbox'));
  const [scenarioScriptId, setScenarioScriptId] = useState(() => getUIPref('dream.scenarioScriptId', 'prison_demo'));
  const [appearance, setAppearance] = useState<DreamAppearance>(() => loadDreamAppearance());
  const [backgrounds, setBackgrounds] = useState(() => avatarStore.get().dreamBackgrounds);
  const [defaultHerAvatarDataUrl, setDefaultHerAvatarDataUrl] = useState(() => avatarStore.get().her.dataUrl);
  const [loadedFontFamily, setLoadedFontFamily] = useState<string | null>(null);
  // Soft retention state: shown when backend returns retained=true from /dream/wake
  const [retentionText, setRetentionText] = useState<string | null>(null);
  const [retentionDreamId, setRetentionDreamId] = useState<string | null>(null);
  const [replayDreamId, setReplayDreamId] = useState<string | null>(null);
  const [replayViewActive, setReplayViewActive] = useState(false);
  const [replayDetail, setReplayDetail] = useState<DreamArchiveDetailResponse | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState(false);
  const replayRequestRef = useRef(0);
  const observedDreamRef = useRef<ObservedDreamStatus | null>(null);
  const closeIssuedRef = useRef(false);
  const replayActive = replayViewActive;
  const [presentationMode, setPresentationMode] = useState<DreamPresentationMode>(() => {
    const saved = getUIPref<unknown>('dream.presentationMode', 'live2d');
    return isDreamPresentationMode(saved) ? saved : 'live2d';
  });

  // DreamPrefsPane writes dream.presentationMode; pick it up when the modal closes.
  useEffect(() => {
    if (openModal !== null) return;
    const saved = getUIPref<unknown>('dream.presentationMode', 'live2d');
    if (isDreamPresentationMode(saved)) setPresentationMode(saved);
  }, [openModal ]);

  const switchPresentationMode = useCallback((next: DreamPresentationMode) => {
    setPresentationMode(next);
    setUIPref('dream.presentationMode', next);
  }, []);

  const updateAppearance = useCallback((patch: Partial<DreamAppearance>) => {
    setAppearance(current => {
      const next = { ...current, ...patch };
      saveDreamAppearance(next);
      return next;
    });
  }, []);

  useEffect(() => avatarStore.subscribe(config => {
    setBackgrounds(config.dreamBackgrounds);
    setDefaultHerAvatarDataUrl(config.her.dataUrl);
  }), []);

  useEffect(() => {
    if (!appearance.fontFile) {
      setLoadedFontFamily(null);
      return;
    }
    const family = dreamFontFamily(appearance.fontFile)!;
    const font = new FontFace(family, `url("${dreamFontUrl(appearance.fontFile)}")`);
    let disposed = false;
    font.load()
      .then(loaded => {
        if (disposed) return;
        document.fonts.add(loaded);
        setLoadedFontFamily(family);
      })
      .catch(() => {
        if (!disposed) setLoadedFontFamily(null);
      });
    return () => { disposed = true; };
  }, [appearance.fontFile]);

  const closeWindowOnce = useCallback(() => {
    if (closeIssuedRef.current) return;
    closeIssuedRef.current = true;
    refreshState();
    setPhase('ended');
    // Let the final Dream message state commit before the parent unmounts the
    // window. The ref guard still makes HTTP/poll/manual close one-shot.
    window.setTimeout(onClose, 0);
  }, [onClose, refreshState]);

  const handleExited = useCallback(() => {
    closeWindowOnce();
  }, [closeWindowOnce]);

  const singleChat = useDreamChat(handleExited);
  const groupChat = useGroupDreamChat(groupMode ? groupId : null, !replayActive);
  const { messages, loading: chatLoading, streamingActive, send, addSystemMsg } = groupMode ? groupChat : singleChat;
  const dreamCharacterName = getActiveCharacterName();

  const openReplay = useCallback(async (item: DreamArchiveMetadata) => {
    const requestId = ++replayRequestRef.current;
    setSideTab('replay');
    setSideOpen(true);
    setReplayDreamId(item.dream_id);
    setReplayViewActive(true);
    setReplayDetail(null);
    setReplayError(false);
    setReplayLoading(true);
    try {
      const detail = await dreamGetArchive(item.dream_id, item.char_id);
      if (requestId !== replayRequestRef.current) return;
      if (!isCurrentReplayRequest(requestId, replayRequestRef.current, item.dream_id, detail.dream_id)) {
        setReplayError(true);
        return;
      }
      setReplayDetail(detail);
    } catch {
      if (requestId === replayRequestRef.current) setReplayError(true);
    } finally {
      if (requestId === replayRequestRef.current) setReplayLoading(false);
    }
  }, []);

  const closeReplay = useCallback(() => {
    replayRequestRef.current += 1;
    setReplayViewActive(false);
    setReplayDetail(null);
    setReplayLoading(false);
    setReplayError(false);
  }, []);

  useEffect(() => () => { replayRequestRef.current += 1; }, []);

  // Keep phase in sync with backend state on every poll.
  // Exception: never interrupt an in-progress enter attempt.
  useEffect(() => {
    if (!dreamState || phase === 'entering') return;
    const { status } = dreamState;
    if (status === 'DREAM_ACTIVE' || status === 'DREAM_EXIT_REQUESTED') {
      const dreamId = String(dreamState.dream_id || '').trim();
      if (dreamId) {
        observedDreamRef.current = { dreamId, status };
      }
      if (status === 'DREAM_EXIT_REQUESTED' && dreamId) {
        setRetentionDreamId(dreamId);
        // A backend restart can leave a valid confirmation-pending session
        // without the original in-memory retention sentence.  Keep the
        // choice visible and tied to the observed session instead of silently
        // treating the window as active.
        if (retentionText === null) setRetentionText(t('dream.wake.pending'));
      }
      if (phase !== 'active') {
        if (phase === 'loading') addSystemMsg('— 已在梦境中 —');
        setPhase('active');
      }
    } else if (status === 'DREAM_CLOSING' || status === 'REALITY_AFTERGLOW' || status === 'REALITY_CHAT') {
      const observed = observedDreamRef.current;
      if (shouldAutoCloseDream(observed, { status, dreamId: dreamState.dream_id })) {
        observedDreamRef.current = null;
        closeWindowOnce();
        return;
      }
      if (phase === 'active' || phase === 'ended') {
        if (phase !== 'ended') setPhase('ended');
      } else if (phase !== 'ready') {
        setPhase('ready');
      }
    } else {
      // REALITY_CHAT / DREAM_ENTRANCE_AVAILABLE / DREAM_LOCKED → ready
      if (phase !== 'ready') setPhase('ready');
    }
  }, [dreamState, phase, retentionText, addSystemMsg, closeWindowOnce, t]);

  useEffect(() => {
    if (!dreamState || (dreamState.status !== 'DREAM_ACTIVE' && dreamState.status !== 'DREAM_EXIT_REQUESTED')) return;
    const activeMode = dreamState.dream_mode ?? dreamState.mode;
    if (activeMode === 'sandbox' || activeMode === 'scenario' || activeMode === 'mirror' || activeMode === 'rpg') {
      setEntryMode(activeMode);
      setUIPref('dream.entryMode', activeMode);
    }
    const activeScriptId = dreamState.scenario?.script_id ?? dreamState.script_id;
    if (activeMode === 'scenario' && activeScriptId) {
      setScenarioScriptId(activeScriptId);
      setUIPref('dream.scenarioScriptId', activeScriptId);
    }
  }, [dreamState]);

  const handleEnter = async () => {
    if (groupMode && !groupId) return;
    const scriptId = scenarioScriptId.trim();
    if (!groupMode && entryMode === 'scenario' && !scriptId) {
      setPhaseError('剧本模式需要填写剧本 ID。');
      return;
    }
    setPhase('entering');
    setPhaseError(null);
    try {
      const resp = groupMode
        ? await dreamGroupEnter(groupId!)
        : await dreamEnter({
            dream_mode: entryMode,
            script_id: entryMode === 'scenario' || entryMode === 'rpg' ? scriptId : undefined,
          });
      console.debug('[Dream] dreamEnter response:', resp);
      if (!resp.ok) {
        console.debug('[Dream] dreamEnter rejected:', resp.error);
        setPhaseError(resp.error ?? '无法进入梦境');
        setPhase('ready');
        return;
      }
      await refreshState();
      addSystemMsg(groupMode ? t('groupDream.system.entered') : '— 坠入梦中 —');
      setPhase('active');
    } catch (e) {
      console.debug('[Dream] dreamEnter error:', e);
      const classified = classifyHttpError(e);
      if (classified.status === 409) {
        await refreshState();
        if (!groupMode) {
          setPhaseError(classified.message);
          setPhase('ready');
        } else if (classified.code === 'GROUP_DREAM_ALREADY_ACTIVE') {
          setPhase('active');
          addSystemMsg(t('groupDream.system.entered'));
        } else {
          setPhaseError(classified.code === 'SOLO_DREAM_ACTIVE'
            ? t('groupDream.error.soloActive')
            : classified.retryable ? t('groupDream.error.retryable') : t('groupDream.error.notRetryable'));
          setPhase('ready');
        }
      } else if (classified.status === 503) {
        setPhaseError(`服务暂不可用（${classified.message}）`);
      } else {
        setPhaseError(`连接失败：${classified.message}`);
      }
      if (classified.status !== 409) setPhase('ready');
    }
  };

  const reportDreamTransitionFailure = useCallback(async (message: string) => {
    await refreshState();
    addSystemMsg(message);
  }, [addSystemMsg, refreshState]);

  // Hard exit helper — close the window only after the backend confirms the
  // exit/archive contract.  A network or archive failure keeps a retry path.
  const handleForceExit = useCallback(async () => {
    try {
      const result = groupMode && groupId
        ? await dreamGroupExit(groupId)
        : await dreamExit();
      const confirmed = groupMode && groupId
        ? result.ok && result.exited
        : isConfirmedDreamClose(result);
      if (confirmed) {
        setRetentionText(null);
        setRetentionDreamId(null);
        closeWindowOnce();
        return;
      }
      await reportDreamTransitionFailure(t('dream.wake.archiveUnconfirmed'));
    } catch {
      await reportDreamTransitionFailure(t('dream.wake.requestFailed'));
    }
  }, [groupId, groupMode, closeWindowOnce, reportDreamTransitionFailure, t]);

  const handleConfirmWake = useCallback(async () => {
    const dreamId = retentionDreamId || dreamState?.dream_id || null;
    if (!dreamId) {
      await reportDreamTransitionFailure(t('dream.wake.sessionUnavailable'));
      return;
    }
    try {
      const result = await dreamWake(dreamId);
      if (isConfirmedDreamClose(result)) {
        setRetentionText(null);
        setRetentionDreamId(null);
        closeWindowOnce();
        return;
      }
      await reportDreamTransitionFailure(t('dream.wake.archiveUnconfirmed'));
    } catch {
      await reportDreamTransitionFailure(t('dream.wake.requestFailed'));
    }
  }, [closeWindowOnce, dreamState?.dream_id, reportDreamTransitionFailure, retentionDreamId, t]);

  // WAKE button handler — routes through soft retention gate first.
  // If backend retains: show retention text + stay/leave choice.
  // If backend exits (gate not met / LLM fail / second tap): close window.
  const handleWake = useCallback(async () => {
    if (groupMode && groupId) {
      await handleForceExit();
      return;
    }
    // If retention choice is already showing, second WAKE tap confirms the
    // same dream session through /dream/wake; it is not a UI-only close.
    if (retentionText !== null) {
      await handleConfirmWake();
      return;
    }
    try {
      const result = await dreamWake();
      if (result.retained) {
        // Show retention text as a character message; present stay/leave choice
        addSystemMsg(result.retention_text);
        setRetentionDreamId(result.dream_id);
        setRetentionText(result.retention_text);
      } else if (isConfirmedDreamClose(result)) {
        // Gate not met or LLM failed — backend proved the close/archive.
        closeWindowOnce();
      } else {
        await reportDreamTransitionFailure(t('dream.wake.archiveUnconfirmed'));
      }
    } catch {
      // Network / unexpected error → retain the window and offer retry.
      await reportDreamTransitionFailure(t('dream.wake.requestFailed'));
    }
  }, [groupId, groupMode, retentionText, handleConfirmWake, addSystemMsg, closeWindowOnce, reportDreamTransitionFailure, t]);

  const handleRetentionStay = useCallback(async () => {
    const dreamId = retentionDreamId || dreamState?.dream_id || null;
    if (!dreamId) {
      await reportDreamTransitionFailure(t('dream.wake.sessionUnavailable'));
      return;
    }
    try {
      const result = await dreamResume(dreamId);
      if (isDreamResumeSuccess(result)) {
        setRetentionText(null);
        setRetentionDreamId(null);
        setPhaseError(null);
        await refreshState();
        return;
      }
      await reportDreamTransitionFailure(t('dream.wake.resumeUnconfirmed'));
    } catch {
      await reportDreamTransitionFailure(t('dream.wake.requestFailed'));
    }
  }, [dreamState?.dream_id, refreshState, reportDreamTransitionFailure, retentionDreamId, t]);

  const handleRetentionLeave = useCallback(async () => {
    await handleConfirmWake();
  }, [handleConfirmWake]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (openModal) {
        setOpenModal(null);
        return;
      }
      if (replayActive) {
        closeReplay();
        return;
      }
      handleWake();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeReplay, handleWake, openModal, replayActive]);

  const inputDisabled = phase !== 'active'
    || chatLoading
    || retentionText !== null
    || dreamState?.status === 'DREAM_EXIT_REQUESTED';
  const isRpgDream = (dreamState?.dream_mode ?? dreamState?.mode) === 'rpg';
  const backgroundDataUrl = backgrounds[tone].dataUrl;
  const herAvatarDataUrl = characterAvatarDataUrl ?? defaultHerAvatarDataUrl;

  return (
    <div
      className={`dream-theme dream-theme--${tone}`}
      data-dream-phase="on"
      role="dialog"
      aria-modal="true"
      aria-label="梦境"
      style={{
        '--dream-chat-font-size': `${appearance.chatFontSize}px`,
        '--dream-theme-font-size': `${appearance.themeFontSize}px`,
        '--dream-theme-font-scale': appearance.themeFontSize / 14,
        '--dream-background-blur': `${appearance.backgroundBlur}px`,
        '--dt-flower-dandelion': appearance.accentColor,
        '--dream-accent': appearance.accentColor,
        ...(loadedFontFamily ? {
          '--font-serif': loadedFontFamily,
          '--font-mono': loadedFontFamily,
        } : {}),
        ...(tone === 'day' ? appearance.colorOverridesDay : appearance.colorOverridesNight),
      } as CSSProperties}
    >
      <div className="dream-theme__canvas" />
      <div className="dream-theme__mist" />

      <div className="dream-theme__shell">

        <section
          className="dream-theme__chat"
          aria-label="梦境对话"
        >
          {backgroundDataUrl && (
            <div
              className="dream-theme__chat-background"
              style={{ backgroundImage: `url("${backgroundDataUrl}")` }}
              aria-hidden="true"
            />
          )}
          {!replayActive && (
            <div className="dream-float-head">
              <span className="dream-float-head__pill">{dreamState?.scene_label || t('v5.dream.title')}</span>
              <span className="dream-float-head__actions">
                <button type="button" className="dream-ghost-btn" aria-pressed={sideOpen} onClick={() => setSideOpen(open => !open)}>{t('v5.dream.drawer')}</button>
                <button type="button" className="dream-ghost-btn" aria-label={t('v5.dream.settings')} onClick={() => setOpenModal(openModal === 'prefs' ? null : 'prefs')}>⚙</button>
                <button type="button" className="dream-ghost-btn dream-ghost-btn--wake" onClick={handleWake}>{t('v5.dream.wake')} ✕</button>
              </span>
            </div>
          )}

          {/* State-specific content */}
          {replayActive ? (
            replayLoading ? (
              <div className="dream-theme__stage">
                <span className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-3)', letterSpacing: 1.5 }}>
                  {t('common.loading')}…
                </span>
              </div>
            ) : replayError ? (
              <div className="dream-theme__stage dream-theme__stage--ready">
                <div className="dream-theme__ready-copy">
                  <div className="dream-theme__ready-kicker">REPLAY</div>
                  <div className="dream-theme__ready-title">{t('dreamReplay.loadFailed')}</div>
                </div>
                <button type="button" className="dream-theme__enter" onClick={closeReplay}>
                  {t('dreamReplay.returnToCurrent')}
                </button>
              </div>
            ) : replayDetail ? (
              <DreamReplayTranscript
                detail={replayDetail}
                herDataUrl={herAvatarDataUrl}
                characterName={dreamCharacterName}
                onExit={closeReplay}
              />
            ) : null
          ) : phase === 'loading' && (
            <div className="dream-theme__stage">
              {stateError ? (
                <div className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'oklch(0.52 0.14 20)', letterSpacing: 1 }}>
                  连接失败：{stateError}
                </div>
              ) : (
                <span className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-3)', letterSpacing: 1.5 }}>
                  载入中…
                </span>
              )}
            </div>
          )}

          {!replayActive && phase === 'ready' && (
            <div className="dream-theme__stage dream-theme__stage--ready">
              <div className="dream-theme__ready-copy">
                <div className="dream-theme__ready-kicker">DREAM ENTRANCE</div>
                <div className="dream-theme__ready-title">梦境入口已经打开</div>
                <div className="dream-theme__ready-text">进入后，对话会暂时停在更轻、更慢的地方。</div>
              </div>
              {phaseError && (
                <div className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'oklch(0.52 0.14 20)', letterSpacing: 1 }}>
                  {phaseError}
                </div>
              )}
              <button
                type="button"
                className="dream-theme__enter"
                onClick={handleEnter}
              >
                进入梦境
              </button>
            </div>
          )}

          {!replayActive && phase === 'entering' && (
            <div className="dream-theme__stage">
              <span className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-3)', letterSpacing: 1.5 }}>
                坠入中…
              </span>
            </div>
          )}

          {!replayActive && (phase === 'active' || phase === 'ended') && (
            <>
              {presentationMode === 'three' || presentationMode === 'video' ? (
                <DreamFutureStage mode={presentationMode} onBackToLive2D={() => switchPresentationMode('live2d')} />
              ) : presentationMode === 'live2d' && !isRpgDream ? (
                <DreamLive2DStage
                  dreamState={dreamState}
                  backgroundUrl={backgroundDataUrl}
                  messages={messages}
                  streamingActive={streamingActive}
                  speakerName={dreamCharacterName}
                  inputDisabled={inputDisabled || retentionText !== null}
                  onSend={send}
                />
              ) : (
                <DreamTextStage
                  isRpg={isRpgDream}
                  messages={messages}
                  loading={chatLoading}
                  streamingActive={streamingActive}
                  inputDisabled={inputDisabled || retentionText !== null}
                  herDataUrl={herAvatarDataUrl}
                  mode={mode}
                  roster={groupRoster}
                  speakerName={dreamCharacterName}
                  onSend={send}
                  endedMessage={phase === 'ended' ? '梦境已关闭。按 WAKE 醒来。' : undefined}
                />
              )}
              {retentionText !== null && (
                <div className="dream-theme__retention-bar">
                  <button
                    type="button"
                    className="dream-theme__retention-btn dream-theme__retention-btn--stay"
                    onClick={handleRetentionStay}
                  >
                    留下
                  </button>
                  <button
                    type="button"
                    className="dream-theme__retention-btn dream-theme__retention-btn--leave"
                    onClick={handleRetentionLeave}
                  >
                    还是要醒来
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {sideOpen && (
        <div className="dream-drawer">
          <div className="dream-drawer__tabs" role="tablist" aria-label={t('v5.dream.drawer')}>
            {(['flow', 'status', 'subconscious', 'replay'] as DreamSideTab[]).map(tab => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={sideTab === tab}
                className={`dream-drawer__tab${sideTab === tab ? ' is-active' : ''}`}
                onClick={() => setSideTab(tab)}
              >
                {tab === 'flow' ? '动向' : tab === 'status' ? '状态' : tab === 'subconscious' ? '潜意识' : t('dreamReplay.title')}
              </button>
            ))}
          </div>
          <DreamSidePane
            tab={sideTab}
            dreamState={dreamState}
            mode={mode}
            groupId={groupId}
            roster={groupRoster}
            herDataUrl={herAvatarDataUrl}
            selectedReplayDreamId={replayDreamId}
            onReplaySelect={openReplay}
            onClose={() => setSideOpen(false)}
          />
          <div className="dream-drawer__foot">
            <button type="button" className="dream-drawer__foot-btn" onClick={() => setTone(current => { const next = current === 'day' ? 'night' : 'day'; setUIPref('dream.tone', next); return next; })}>
              {tone === 'day' ? '夜间' : '日间'}
            </button>
            <button type="button" className="dream-drawer__foot-btn" onClick={() => setOpenModal(openModal === 'help' ? null : 'help')}>
              帮助
            </button>
          </div>
        </div>
      )}

      <DreamPrefsPane
        open={openModal === 'prefs'}
        dreamState={dreamState}
        mode={mode}
        groupId={groupId}
        groupRoster={groupRoster}
        entryMode={entryMode}
        scenarioScriptId={scenarioScriptId}
        appearance={appearance}
        onEntryModeChange={mode => {
          setEntryMode(mode);
          setUIPref('dream.entryMode', mode);
        }}
        onScenarioScriptIdChange={scriptId => {
          setScenarioScriptId(scriptId);
          setUIPref('dream.scenarioScriptId', scriptId);
        }}
        onAppearanceChange={updateAppearance}
        onClose={() => setOpenModal(null)}
      />
      <DreamHelpPanel
        open={openModal === 'help'}
        onClose={() => setOpenModal(null)}
      />
    </div>
  );
}

function DreamSidePane({
  tab,
  dreamState,
  mode,
  groupId,
  roster,
  herDataUrl,
  selectedReplayDreamId,
  onReplaySelect,
  onClose,
}: {
  tab: DreamSideTab;
  dreamState: any;
  mode: 'single' | 'group';
  groupId: string | null;
  roster: Record<string, { label: string; avatarDataUrl: string | null }>;
  herDataUrl: string | null;
  selectedReplayDreamId: string | null;
  onReplaySelect: (item: DreamArchiveMetadata) => void;
  onClose: () => void;
}) {
  if (tab === 'flow') {
    return (
      <DreamSidebar
        dreamState={dreamState}
        herDataUrl={herDataUrl}
        onClose={onClose}
      />
    );
  }

  if (tab === 'status') {
    return (
      <DreamStatusSidebar
        dreamState={dreamState}
        mode={mode}
        groupId={groupId}
        roster={roster}
        onClose={onClose}
      />
    );
  }

  if (tab === 'replay') {
    return (
      <DreamReplaySidebar
        selectedDreamId={selectedReplayDreamId}
        onSelect={onReplaySelect}
        onClose={onClose}
      />
    );
  }

  if (tab === 'subconscious') {
    return (
      <aside
        className="dream-theme__sidebar dream-theme__sidebar--subconscious"
        aria-label="梦境潜意识"
        style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div className="dream-side-placeholder__head">
          <div>
            <div className="dream-side-placeholder__title">潜意识</div>
            <div className="dream-side-placeholder__kicker">SUBCONSCIOUS</div>
          </div>
          <button type="button" className="dream-side-placeholder__close" onClick={onClose} aria-label="关闭侧栏">×</button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <SubHiddenStatePanel dreamState={dreamState} />
        </div>
      </aside>
    );
  }

  return null;
}
