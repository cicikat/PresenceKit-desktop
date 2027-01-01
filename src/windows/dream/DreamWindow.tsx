import { useState, useEffect, useCallback, useRef, type CSSProperties } from "react";
import {
  dreamEnter, retryDreamOpening,
  dreamExit,
  dreamWake,
  dreamResume,
  dreamGroupEnter,
  dreamGroupExit,
  dreamGetArchive,
} from "../../shared/api/dream";
import { useDreamState } from "./hooks/useDreamState";
import { useDreamChat } from "./hooks/useDreamChat";
import { useGroupDreamChat } from "./hooks/useGroupDreamChat";
import { DreamSidePane } from "./components/DreamSidePane";
import { useDreamCatalog } from "./components/DreamCatalog";
import { SessionChoices } from "./components/SessionChoices";
import { DreamPrefsPane } from "./components/DreamPrefsPane";
import { DreamHelpPanel } from "./components/DreamHelpPanel";
import { DreamReplayTranscript } from "./components/DreamReplayTranscript";
import { DreamTextStage } from "./components/DreamTextStage";
import { DreamLive2DStage } from "./components/DreamLive2DStage";
import { DreamSceneCard } from './components/DreamSceneCard';
import { PartyRoster, partyReady } from './components/DreamParty';
import type { RpgParty } from '../../shared/api/dream-types';
import { StoryProgress } from './components/DreamGallery';
import { forkDream, sceneCard } from '../../shared/api/sceneCard';
import { validImprovId } from "../../shared/api/rpgImprov";
import { snapshot } from './handoff';
import { DreamNovel } from './components/DreamNovel';
import { useSceneAssets } from './components/SceneAssets';
import { dreamHomeMessages } from '../../shared/i18n/dreamHomeMessages';
import { LongHome } from './components/LongHome';
import type { CastChoice } from '../../shared/api/worldCast';
import { DreamBookCover } from "./components/DreamBookCover";
import type { Bookmark } from "./dreamReader";
import { type DreamPresentationMode } from "./dreamPresentation";
import { isCurrentReplayRequest } from "./replaySelection";
import { classifyHttpError } from "../../shared/api/httpError";
import { getUIPref, setUIPref } from "../../shared/uiPreferences";
import { avatarStore } from "../../shared/avatars/store";
import type { DreamArchiveDetailResponse, DreamArchiveMetadata, DreamEntryMode } from "../../shared/api/dream-types";
import { getActiveCharacterInfo, getActiveCharacterName, subscribeActiveCharacter } from "../../shared/activeCharacter";
import {
  dreamFontFamily,
  dreamFontUrl,
  loadDreamAppearance,
  saveDreamAppearance,
  type DreamAppearance,
} from "../../shared/dreamAppearance";
import "../../shared/dream/DreamTokens.css";
import "./dreamBook.css";
import { useI18n } from "../../shared/i18n";
import { isConfirmedDreamClose, isDreamResumeSuccess } from "./dreamWakeTransition";
import { useDreamLifecycle } from "./hooks/useDreamLifecycle";
type DreamSideTab = "flow" | "status" | "subconscious" | "replay";
type DreamModal = "world" | "prefs" | "help" | null;
type DreamTone = "day" | "night";
interface DreamWindowProps {
  mode?: "single" | "group";
  groupId?: string | null;
  groupRoster?: Record<string, { label: string; avatarDataUrl: string | null }>;
  characterAvatarDataUrl?: string | null;
  onClose: () => void;
  onDismiss?: () => void;
}
export function DreamWindow(props: DreamWindowProps) {
  const [id, setId] = useState(() => getActiveCharacterInfo().id);
  useEffect(() => {
    const stop = subscribeActiveCharacter(info => setId(info.id));
    setId(getActiveCharacterInfo().id);
    return stop;
  }, []);
  return <CharacterDreamWindow key={props.mode === 'group' ? 'group' : id} {...props}/>;
}
function CharacterDreamWindow({
  mode = "single",
  groupId = null,
  groupRoster = {},
  characterAvatarDataUrl = null,
  onClose,
  onDismiss = onClose,
}: DreamWindowProps) {
  const { t } = useI18n();
  const groupMode = mode === "group" && !!groupId;
  const { dreamState, legacy, stateError, refresh: refreshState, beginWrite, endWrite, entered, resumed, alive } = useDreamState(mode, groupId);
  const [sessionChoices, setSessionChoices] = useState<Record<string,string|boolean>>({});
  const [sideOpen, setSideOpen] = useState(false);
  const [sideTab, setSideTab] = useState<DreamSideTab>("flow");
  const [openModal, setOpenModal] = useState<DreamModal>(null);
  const [tone, setTone] = useState<DreamTone>(() => getUIPref("dream.tone", "night"));
  const [entryMode, setEntryMode] = useState<DreamEntryMode>(() =>
    getUIPref<DreamEntryMode>("dream.entryMode", "sandbox"),
  );
  const catalog = useDreamCatalog(groupMode, openModal === "world" || openModal === "prefs", entryMode);
  const [cast, setCast] = useState<import('../../shared/api/worldCast').CastChoice>();
  const [castCharacter] = useState(() => getActiveCharacterInfo().id);
  const home = dreamHomeMessages[useI18n().language];
  const links = {
    worlds: () => setOpenModal('world'),
    replay: () => { setSideTab('replay'); setSideOpen(true); },
    galleries: dreamState?.galleries,
  };
  const [scenarioScriptId, setScenarioScriptId] = useState(() => getUIPref("dream.scenarioScriptId", ""));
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
  const replayActive = replayViewActive;
  const [presentationMode, setPresentationMode] = useState<DreamPresentationMode>(() => {
    const saved = getUIPref<unknown>('dream.presentationMode', 'text');
    return saved === 'live2d' || saved === 'novel' ? saved : 'text';
  });
  const [draft, setDraft] = useState('');
  const readingPosition = useRef<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const exitQueued = useRef(false);
  const [exitPending, setExitPending] = useState(false);
  const queueExit = () => { exitQueued.current = true; setExitPending(true); };
  const [archiveFailed, setArchiveFailed] = useState(false);
  const bookmark = useRef<Bookmark | null>(null);
  const runOnce = async (perform: () => Promise<void>) => {
    if (operation.current) return;
    operation.current = true;
    beginWrite();
    setBusy(true);
    setNotice(null);
    try { await perform(); } finally { endWrite(); operation.current = false; setBusy(false); }
  };
  const switchPresentationMode = useCallback((next: DreamPresentationMode) => {
    setNotice(null);
    setPresentationMode(next);
    setUIPref('dream.presentationMode', next);
  }, []);
  const updateAppearance = useCallback((patch: Partial<DreamAppearance>) => {
    setAppearance((current) => {
      const next = { ...current, ...patch };
      saveDreamAppearance(next);
      return next;
    });
  }, []);
  useEffect(
    () =>
      avatarStore.subscribe((config) => {
        setBackgrounds(config.dreamBackgrounds);
        setDefaultHerAvatarDataUrl(config.her.dataUrl);
      }),
    [],
  );
  useEffect(() => {
    if (!appearance.fontFile) {
      setLoadedFontFamily(null);
      return;
    }
    const family = dreamFontFamily(appearance.fontFile)!;
    const font = new FontFace(family, `url("${dreamFontUrl(appearance.fontFile)}")`);
    let disposed = false;
    font
      .load()
      .then((loaded) => {
        if (disposed) return;
        document.fonts.add(loaded);
        setLoadedFontFamily(family);
      })
      .catch(() => {
        if (!disposed) setLoadedFontFamily(null);
      });
    return () => {
      disposed = true;
    };
  }, [appearance.fontFile]);

  const closeHandlerRef = useRef<() => void>(() => undefined);
  const handleExited = useCallback(() => closeHandlerRef.current(), []);
  const sessionId = groupMode ? groupId : dreamState?.dream_id;
  const handoff = groupMode ? undefined : snapshot(dreamState);
  const singleChat = useDreamChat(handleExited, sessionId ?? '', handoff, setDraft, refreshState);
  const polledCard = sceneCard(dreamState?.scene_card, sessionId || undefined);
  const currentCard = singleChat.latestCard && (singleChat.latestCard.turn > (polledCard?.turn ?? -1) || (singleChat.latestCard.turn === polledCard?.turn && Number(singleChat.latestCard.token?.split('.')[0]) >= Number(polledCard.token?.split('.')[0])))
    ? singleChat.latestCard : polledCard;
  useEffect(() => {
    readingPosition.current = null;
    bookmark.current = null;
    setDraft('');
  }, [sessionId]);
  const groupChat = useGroupDreamChat(groupMode ? groupId : null, !replayActive);
  const { messages, loading: chatLoading, streamingActive, send, addSystemMsg } = groupMode ? groupChat : singleChat;
  const onPendingWake = useCallback(
    (dreamId: string) => {
      setRetentionDreamId(dreamId);
      setRetentionText(t("dream.wake.pending"));
    },
    [t],
  );
  const { phase, setPhase, phaseError, setPhaseError, closeWindowOnce } = useDreamLifecycle({
    dreamState,
    retentionText,
    addSystemMsg,
    onClose,
    pauseClose: busy || archiveFailed,
    onPendingWake,
  });
  useEffect(() => {
    closeHandlerRef.current = closeWindowOnce;
  }, [closeWindowOnce]);
  const dreamCharacterName = getActiveCharacterName();

  const openReplay = useCallback(async (item: DreamArchiveMetadata) => {
    if (!item.char_id || item.char_id !== getActiveCharacterInfo().id) return;
    const requestId = ++replayRequestRef.current;
    setSideTab("replay");
    setSideOpen(false);
    setReplayDreamId(item.dream_id);
    setReplayViewActive(true);
    setReplayDetail(null);
    setReplayError(false);
    setReplayLoading(true);
    try {
      const detail = await dreamGetArchive(item.dream_id, item.char_id);
      if (requestId !== replayRequestRef.current) return;
      if (detail.char_id !== item.char_id || detail.char_id !== getActiveCharacterInfo().id ||
          detail.metadata.dream_id !== item.dream_id || detail.metadata.char_id !== item.char_id ||
          !isCurrentReplayRequest(requestId, replayRequestRef.current, item.dream_id, detail.dream_id)) {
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

  useEffect(
    () => () => {
      replayRequestRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (!dreamState || (dreamState.status !== "DREAM_ACTIVE" && dreamState.status !== "DREAM_EXIT_REQUESTED")) return;
    const activeMode = dreamState.dream_mode ?? dreamState.mode;
    if (activeMode === "sandbox" || activeMode === "scenario" || activeMode === "mirror" || activeMode === "rpg") {
      setEntryMode(activeMode);
      setUIPref("dream.entryMode", activeMode);
    }
    const activeScriptId = dreamState.scenario?.script_id ?? dreamState.script_id;
    if (activeMode === "scenario" && activeScriptId) {
      setScenarioScriptId(activeScriptId);
      setUIPref("dream.scenarioScriptId", activeScriptId);
    }
  }, [dreamState]);

  const handleEnter = async (party?: RpgParty, improvId?: string, residence?: CastChoice) => {
    const requestedMode = residence ? 'sandbox' : entryMode;
    const requestedCast = residence ?? cast;
    if (groupMode && !groupId) return;
    if (!groupMode && requestedMode === "sandbox" && requestedCast && getActiveCharacterInfo().id !== castCharacter) return;
    if (improvId !== undefined && (groupMode || entryMode !== 'rpg' || !catalog.rpg || !validImprovId(improvId))) return;
    const scriptId = improvId ?? scenarioScriptId.trim();
    const module = !groupMode && requestedMode === "rpg" ? catalog.stories?.find(s => s.id === scriptId) : undefined;
    const points = improvId ? 9 : module?.rpg_points;
    if (module?.rpg_rules === 'unsupported' || (module?.rpg_rules && points === undefined)) return;
    if (points !== undefined && (!party || !partyReady(party, points) || getActiveCharacterInfo().id !== castCharacter)) return;
    if (!improvId && !groupMode && (requestedMode === "scenario" || requestedMode === "rpg") &&
        (!catalog.stories?.some(s => s.id === scriptId) || (requestedMode === "rpg" && !catalog.rpg))) {
      setPhaseError("请重新选择可用的模式与剧本。");
      return;
    }
    exitQueued.current = false;
    setExitPending(false);
    setPhase("entering");
    setPhaseError(null);
    try {
      const resp = groupMode
        ? await dreamGroupEnter(groupId!)
        : await dreamEnter({
            dream_mode: requestedMode,
            session_choices: Object.fromEntries(Object.entries(sessionChoices).filter(([key]) =>
              dreamState?.session_fields?.some(field => field.key === key && field.modes.includes(requestedMode)))) ,
            ...(party && points !== undefined ? { rpg_party: party } : {}),
            scenario_graph_version: requestedMode === 'scenario'
              ? catalog.stories?.find(s => s.id === scriptId)?.graph_version : undefined,
            cast: requestedMode === "sandbox" ? requestedCast : undefined,
            script_id: requestedMode === "scenario" || requestedMode === "rpg" ? scriptId : undefined,
          });
      if (!alive.current) return;
      if (!resp.ok) {
        console.debug("[Dream] dreamEnter rejected:", resp.error);
        setPhaseError(t('v5.dream.ui.failed'));
        setPhase("ready");
        return;
      }
      entered(resp);
      addSystemMsg(groupMode ? t("groupDream.system.entered") : "— 坠入梦中 —");
      if (groupMode && resp.opening) groupChat.openWith(resp.opening);
      setPhase(resp.dream_id ? "active" : "loading");
      if (exitQueued.current && resp.dream_id && !groupMode) {
        await handleWake(resp.dream_id);
      }
    } catch (e) {
      console.debug("[Dream] dreamEnter error:", e);
      const classified = classifyHttpError(e);
      if (classified.status === 409) {
        if (!groupMode) {
          setPhaseError(t('v5.dream.ui.failed'));
          setPhase("ready");
        } else if (classified.code === "GROUP_DREAM_ALREADY_ACTIVE") {
          setPhase("active");
          addSystemMsg(t("groupDream.system.entered"));
        } else {
          setPhaseError(
            classified.code === "SOLO_DREAM_ACTIVE"
              ? t("groupDream.error.soloActive")
              : classified.retryable
                ? t("groupDream.error.retryable")
                : t("groupDream.error.notRetryable"),
          );
          setPhase("ready");
        }
      } else {
        setPhaseError(t('v5.dream.ui.failed'));
        setPhase("ready");
      }
    }
  };

  const reportDreamTransitionFailure = useCallback(
    async (message: string) => {
      setNotice(message);
    },
    [],
  );

  // Hard exit helper — close the window only after the backend confirms the
  // exit/archive contract.  A network or archive failure keeps a retry path.
  const handleForceExit = useCallback(async () => {
    try {
      const result = groupMode && groupId ? await dreamGroupExit(groupId) : await dreamExit();
      const confirmed = groupMode && groupId ? result.ok && result.exited : isConfirmedDreamClose(result);
      if (confirmed) {
        setRetentionText(null);
        setRetentionDreamId(null);
        closeWindowOnce();
        return;
      }
      await reportDreamTransitionFailure(t("dream.wake.archiveUnconfirmed"));
    } catch {
      await reportDreamTransitionFailure(t("dream.wake.requestFailed"));
    }
  }, [groupId, groupMode, closeWindowOnce, reportDreamTransitionFailure, t]);

  const handleConfirmWake = useCallback(async () => {
    const dreamId = retentionDreamId || dreamState?.dream_id || null;
    if (!dreamId) {
      await reportDreamTransitionFailure(t("dream.wake.sessionUnavailable"));
      return;
    }
    try {
      const result = await dreamWake(dreamId);
      if (isConfirmedDreamClose(result)) {
        if (!result.retained && result.archive_ok === false) { setArchiveFailed(true); return; }
        setRetentionText(null);
        setRetentionDreamId(null);
        closeWindowOnce();
        return;
      }
      await reportDreamTransitionFailure(t("dream.wake.archiveUnconfirmed"));
    } catch {
      await reportDreamTransitionFailure(t("dream.wake.requestFailed"));
    }
  }, [closeWindowOnce, dreamState?.dream_id, reportDreamTransitionFailure, retentionDreamId, t]);

  // WAKE button handler — routes through soft retention gate first.
  // If backend retains: show retention text + stay/leave choice.
  // If backend exits (gate not met / LLM fail / second tap): close window.
  const handleWake = useCallback(async (enteredId?: string) => {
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
      const id = enteredId || dreamState?.dream_id;
      if (!id) {
        await reportDreamTransitionFailure(t("dream.wake.sessionUnavailable"));
        return;
      }
      const result = await dreamWake(id);
      if (result.retained) {
        // Show retention text as a character message; present stay/leave choice
        setRetentionDreamId(result.dream_id);
        setRetentionText(result.retention_text);
      } else if (isConfirmedDreamClose(result)) {
        // Gate not met or LLM failed — backend proved the close/archive.
        closeWindowOnce();
      } else {
        await reportDreamTransitionFailure(t("dream.wake.archiveUnconfirmed"));
      }
    } catch {
      // Network / unexpected error → retain the window and offer retry.
      await reportDreamTransitionFailure(t("dream.wake.requestFailed"));
    }
  }, [
    groupId,
    groupMode,
    retentionText,
    handleConfirmWake,
    dreamState?.dream_id,
    closeWindowOnce,
    reportDreamTransitionFailure,
    t,
  ]);

  const handleRetentionStay = useCallback(async () => {
    const dreamId = retentionDreamId || dreamState?.dream_id || null;
    if (!dreamId) {
      await reportDreamTransitionFailure(t("dream.wake.sessionUnavailable"));
      return;
    }
    try {
      const result = await dreamResume(dreamId);
      if (isDreamResumeSuccess(result)) {
        setRetentionText(null);
        setRetentionDreamId(null);
        setPhaseError(null);
        resumed(dreamId);
        return;
      }
      await reportDreamTransitionFailure(t("dream.wake.resumeUnconfirmed"));
    } catch {
      await reportDreamTransitionFailure(t("dream.wake.requestFailed"));
    }
  }, [dreamState?.dream_id, resumed, reportDreamTransitionFailure, retentionDreamId, setPhaseError, t]);

  const handleRetentionLeave = useCallback(async () => {
    await handleConfirmWake();
  }, [handleConfirmWake]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      const actions = document.querySelector<HTMLDetailsElement>('.dream-actions[open]');
      if (actions) {
        actions.open = false;
        actions.querySelector('summary')?.focus();
        return;
      }
      if (openModal) {
        setOpenModal(null);
        return;
      }
      if (sideOpen) { setSideOpen(false); return; }
      if (replayActive) {
        closeReplay();
        return;
      }
      if (phase === "entering" && !groupMode) queueExit();
      if ((phase === "ready" || phase === "loading") && !busy) onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeReplay, openModal, replayActive, sideOpen, phase, busy, groupMode, onDismiss]);

  useEffect(() => {
    const requestReturn = () => {
      if (phase === "entering" && !groupMode) queueExit();
      else if (!busy && (phase === "ready" || phase === "loading" || archiveFailed)) onDismiss();
      else if (!busy && phase === "active" && retentionText === null) void runOnce(handleWake);
    };
    window.addEventListener("request-dream-return", requestReturn);
    return () => window.removeEventListener("request-dream-return", requestReturn);
  });

  const handoffLocked = !groupMode && (dreamState?.dream_mode ?? dreamState?.mode) !== 'rpg' &&
    ((!handoff && !legacy) || singleChat.synchronizing || !!stateError);
  useEffect(()=>{
    if (dreamState?.opening_status !== 'pending' && !dreamState?.suggestion?.pending) return;
    const timer = window.setTimeout(refreshState,750);
    return ()=>window.clearTimeout(timer);
  },[dreamState,refreshState]);
  const suggestion = !groupMode && phase === "active" && !handoffLocked && !chatLoading && dreamState?.suggestion?.char_id === getActiveCharacterInfo().id
    ? dreamState?.suggestion?.text : undefined;
  const inputDisabled =
    handoffLocked || busy || archiveFailed || phase !== "active" || chatLoading || retentionText !== null || dreamState?.status === "DREAM_EXIT_REQUESTED";
  const isRpgDream = (dreamState?.dream_mode ?? dreamState?.mode) === "rpg";
  const active = phase === "active" && !archiveFailed;
  const showSyncRetry = active && handoffLocked && !chatLoading && retentionText === null &&
    dreamState?.status === 'DREAM_ACTIVE' && (!!stateError || !singleChat.synchronizing || singleChat.stale);
  const sendMessage = !groupMode && !handoff && dreamState?.scenario?.graph
    ? (text: string) => send(text).finally(refreshState) : send;
  const closing = phase === "closing" && !archiveFailed;
  const setMode = (next: DreamEntryMode) => {
    setPhaseError(null); setEntryMode(next); setUIPref('dream.entryMode', next);
  };
  const setScript = (id: string) => { setScenarioScriptId(id); setUIPref('dream.scenarioScriptId', id); };
  const assets = useSceneAssets(castCharacter, !active || groupMode || isRpgDream ? null : dreamState);
  const backgroundDataUrl = active && !replayActive && assets.background || backgrounds[tone].dataUrl;
  const herAvatarDataUrl = characterAvatarDataUrl ?? defaultHerAvatarDataUrl;

  return (
    <div
      className={`dream-theme dream-theme--${tone}`}
      data-dream-phase="on"
      role="dialog"
      aria-modal="true"
      aria-label="梦境"
      style={
        {
          "--dream-chat-font-size": `${appearance.chatFontSize}px`,
          "--dream-theme-font-size": `${appearance.themeFontSize}px`,
          "--dream-theme-font-scale": appearance.themeFontSize / 14,
          "--dream-background-blur": `${appearance.backgroundBlur}px`,
          "--dt-flower-dandelion": appearance.accentColor,
          "--dream-accent": appearance.accentColor,
          ...(loadedFontFamily
            ? {
                "--font-serif": loadedFontFamily,
                "--font-mono": loadedFontFamily,
              }
            : {}),
          ...(tone === "day" ? appearance.colorOverridesDay : appearance.colorOverridesNight),
        } as CSSProperties
      }
    >
      <div className="dream-theme__canvas" />
      <div className="dream-theme__mist" />

      <div className="dream-theme__shell">

        <section className="dream-theme__chat" aria-label="梦境对话">
          {backgroundDataUrl && (
            <div
              className="dream-theme__chat-background"
              style={{ backgroundImage: `url("${backgroundDataUrl}")` }}
              aria-hidden="true"
            />
          )}
          {!replayActive && (
            <header className="dream-bookbar">
              {active || closing ? <button type="button" className="dream-bookbar__scene" aria-pressed={sideOpen}
                onClick={() => { setSideTab("flow"); setSideOpen(!sideOpen); }}>
                {dreamState?.scene_label || t('v5.dream.title')} ﹀
              </button> : phase === 'entering' && !groupMode ?
                <button type="button" disabled={exitPending} onClick={queueExit}>‹ {t('v5.dream.ui.return')}</button>
                : <button type="button" disabled={busy} onClick={onDismiss}>‹ {t('v5.dream.ui.return')}</button>}
              <span className="dream-bookbar__actions">
                {!groupMode && dreamState?.session_fields && (active || phase === 'ready') &&
                  <SessionChoices key={dreamState.dream_id ?? castCharacter} state={dreamState}
                    mode={active ? dreamState.dream_mode ?? entryMode : entryMode}
                    preview={{dream_mode:entryMode,script_id:['rpg','scenario'].includes(entryMode)?scenarioScriptId:undefined,
                      scenario_graph_version:entryMode==='scenario'?catalog.stories?.find(s=>s.id===scenarioScriptId)?.graph_version:undefined,
                      cast:entryMode==='sandbox'?cast:undefined}}
                    active={active} choices={sessionChoices} update={setSessionChoices} refresh={refreshState} />}
                {active && <details className="dream-actions" onBlur={e=>{
                  if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
                }}>
                  <summary aria-label={home.more}>•••</summary>
                  <div onClick={e=>{if ((e.target as Element).closest('button')) e.currentTarget.closest('details')?.removeAttribute('open');}}>
                {active && !isRpgDream && <button type="button" onClick={() => switchPresentationMode(presentationMode === 'live2d' ? 'text' : 'live2d')}>
                  {presentationMode === 'live2d' ? t('v5.dream.ui.read') : t('v5.dream.ui.live')}
                </button>}
                {active && !isRpgDream && <button type="button"
                  onClick={() => switchPresentationMode(presentationMode === 'novel' ? 'text' : 'novel')}>
                  {presentationMode === 'novel' ? t('v5.dream.ui.read') : home.novel}
                </button>}
                {!groupMode && !showSyncRetry && <button type="button" onClick={refreshState}>{home.sync}</button>}
                {!groupMode && <button type="button" onClick={links.replay}>{t('v5.dream.ui.book')}</button>}
                <button type="button" onClick={()=>setOpenModal('prefs')}>{t('v5.dream.settings')}</button>
                {!groupMode && <button type="button" disabled={busy} onClick={()=>void runOnce(handleForceExit)}>{t('v5.dream.stage.exit')}</button>}
                  </div>
                </details>}
                {!active && !groupMode && <button type="button" className="dream-open-book" onClick={() => {
                  setSideTab('replay'); setSideOpen(true);
                }}>{t('v5.dream.ui.book')}</button>}
                {!active && <button type="button" aria-label={t('v5.dream.settings')} onClick={() => setOpenModal('prefs')}>⚙</button>}
                {active && retentionText === null && <button type="button" className="dream-bookbar__wake"
                  disabled={busy} onClick={() => void runOnce(handleWake)}>{t('v5.dream.wake')}</button>}
              </span>
            </header>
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
                onFork={phase === 'ready' && !groupMode ? (turn, slot) => runOnce(async () => {
                  const response = await forkDream(replayDetail.dream_id, replayDetail.char_id, turn, slot, replayDetail.scenario_graph_version);
                  if (!response.ok || !response.dream_id) throw new Error('fork_failed');
                  if (!alive.current) return;
                  closeReplay(); setSideOpen(false); entered(response); setPhase("active");
                }) : undefined}
                herDataUrl={herAvatarDataUrl}
                characterName={dreamCharacterName}
                onExit={closeReplay}
              />
            ) : null
          ) : phase === 'loading' && (
            <div className="dream-theme__stage">
              {stateError ? (
                <div className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'oklch(0.52 0.14 20)', letterSpacing: 1 }}>
                  {t('v5.dream.ui.offline')} <button type="button" onClick={refreshState}>{t('v5.dream.ui.retry')}</button>
                </div>
              ) : (
                <span className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-3)', letterSpacing: 1.5 }}>
                  {t('common.loading')}…
                </span>
              )}
            </div>
          )}

          {!replayActive && phase === 'ready' && (
            <DreamBookCover onHome={choice=>void runOnce(()=>handleEnter(undefined,undefined,choice))}
              prefsOpen={openModal === 'world' || openModal === 'prefs'} links={links} key={castCharacter} gallery={dreamState?.galleries?.[scenarioScriptId]} catalog={catalog} cast={cast} onCast={setCast} name={dreamCharacterName} group={groupMode} mode={entryMode} script={scenarioScriptId}
              error={phaseError} onMode={setMode} onScript={setScript} onEnter={(party, id) => void runOnce(() => handleEnter(party, id))} />
          )}

          {!replayActive && phase === 'entering' && (
            <div className="dream-theme__stage">
              <span className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-3)', letterSpacing: 1.5 }}>
                {exitPending ? t('dream.wake.queued') : '坠入中…'}
              </span>
            </div>
          )}

          {!replayActive && (phase === 'active' || phase === 'ended' || closing || archiveFailed) && (
            <>
              {showSyncRetry && <div className="dream-stage-line" role="status">
                {stateError ? t('v5.dream.ui.offline') : home.locked}
                <button type="button" disabled={chatLoading} onClick={refreshState}>{home.sync}</button>
              </div>}
              {!groupMode && active && isRpgDream && <PartyRoster rules={dreamState?.rpg_rules} party={dreamState?.rpg_party} name={dreamCharacterName}/>}
              {!groupMode && active && dreamState?.scenario?.graph &&
                <StoryProgress key={sessionId} graph={dreamState.scenario.graph} session={sessionId ?? ''}
                  refresh={refreshState} disabled={inputDisabled || chatLoading || !!retentionText} />}
              {!groupMode && active && currentCard && (!currentCard.dream_id || currentCard.dream_id === sessionId) &&
                <DreamSceneCard key={"scene-"+sessionId} messages={singleChat.messages} session={sessionId ?? ''} card={currentCard} disabled={inputDisabled || chatLoading || !!retentionText}
                  save={a => singleChat.save(a).finally(refreshState)} fill={setDraft} act={(s,a) => void singleChat.send(s,a).finally(refreshState)} />}
              {active && !groupMode && dreamState?.dream_mode === 'sandbox' && dreamState.long_home_id &&
                <LongHome key={dreamState.long_home_id} current={dreamState.long_home_id} disabled={inputDisabled}/>}
              {active && !isRpgDream && !groupMode && assets.panel}
              {dreamState?.opening_status === 'retry' && dreamState.dream_id &&
                <button onClick={()=>void retryDreamOpening(dreamState.dream_id!).finally(refreshState)}>{t('dream.session.retryOpening')}</button>}
              {presentationMode === 'novel' && !isRpgDream ? (
                <DreamNovel suggestion={suggestion} key={"novel-"+sessionId} session={sessionId || ''} messages={messages} bookmark={bookmark}
                  input={draft} setInput={setDraft} disabled={inputDisabled} send={sendMessage}
                  streaming={streamingActive} name={dreamCharacterName} roster={groupRoster}/>
              ) : presentationMode === 'live2d' && !isRpgDream ? (
                <DreamLive2DStage suggestion={suggestion} appearance={assets} key={sessionId} input={draft} setInput={setDraft}
                  bookmark={bookmark} paused={!!openModal || sideOpen || busy || retentionText !== null}
                  roster={groupRoster}
                  dreamState={dreamState}
                  backgroundUrl={backgroundDataUrl}
                  messages={messages}
                  streamingActive={streamingActive}
                  speakerName={dreamCharacterName}
                  inputDisabled={inputDisabled || retentionText !== null}
                  onSend={sendMessage}
                />
              ) : (
                <DreamTextStage suggestion={suggestion} suggestionRevision={dreamState?.suggestion?.revision}
                  openingPending={dreamState?.opening_status === 'pending'} key={"text-"+sessionId} session={sessionId ?? ""} onRpgRefresh={refreshState} draft={draft} onDraft={setDraft} position={readingPosition}
                  isRpg={isRpgDream}
                  messages={messages}
                  loading={chatLoading}
                  streamingActive={streamingActive}
                  inputDisabled={inputDisabled || retentionText !== null}
                  herDataUrl={herAvatarDataUrl}
                  mode={mode}
                  roster={groupRoster}
                  speakerName={dreamCharacterName}
                  onSend={sendMessage}
                />
              )}
              {notice && !archiveFailed && <div className="dream-stage-line" role="status">{notice}</div>}
              {archiveFailed ? <div className="dream-decision" role="alert">{t('v5.dream.ui.closed')}
                <button type="button" onClick={onDismiss}>{t('v5.dream.ui.return')}</button>
              </div> : closing ? <div className="dream-decision" role="status">{t('v5.dream.ui.closing')}
                <button type="button" disabled={busy} onClick={() => void runOnce(groupMode ? handleForceExit : handleConfirmWake)}>
                  {t('v5.dream.ui.retry')}
                </button>
              </div> : retentionText !== null && (
                <div className="dream-decision" role="group" aria-label={t('v5.dream.wake')}>
                  <p>{retentionText}</p>
                  <button type="button" disabled={busy} onClick={() => void runOnce(handleRetentionStay)}>{t('v5.dream.ui.stay')}</button>
                  <button type="button" disabled={busy} onClick={() => void runOnce(handleRetentionLeave)}>{t('v5.dream.ui.leave')}</button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {sideOpen && (
        <div className="dream-drawer">
          <div className="dream-drawer__tabs" role="tablist" aria-label={t('v5.dream.drawer')}>
            {((active || closing ? groupMode ? ['flow', 'status', 'subconscious'] : ['flow', 'status', 'subconscious', 'replay'] : ['replay']) as DreamSideTab[]).map(tab => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={sideTab === tab}
                className={`dream-drawer__tab${sideTab === tab ? ' is-active' : ''}`}
                onClick={() => setSideTab(tab)}
              >
                {tab === 'flow' ? t('v5.dream.ui.flow') : tab === 'status' ? t('v5.dream.ui.status') : tab === 'subconscious' ? t('v5.dream.ui.sub') : t('v5.dream.ui.book')}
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
              {tone === 'day' ? t('v5.dream.ui.night') : t('v5.dream.ui.day')}
            </button>
            <button type="button" className="dream-drawer__foot-btn" onClick={() => setOpenModal(openModal === 'help' ? null : 'help')}>
              {t("v5.dream.ui.help")}
            </button>
          </div>
        </div>
      )}

      <DreamPrefsPane catalog={catalog}
        worldTab={openModal === "world"} open={openModal === "prefs" || openModal === "world"}
        dreamState={dreamState}
        mode={mode}
        groupId={groupId}
        groupRoster={groupRoster}
        entryMode={entryMode}
        scenarioScriptId={scenarioScriptId}
        appearance={appearance}
        currentPresentation={presentationMode} onPresentation={switchPresentationMode}
        onEntryModeChange={setMode}
        onScenarioScriptIdChange={setScript}
        onAppearanceChange={updateAppearance}
        onClose={() => setOpenModal(null)}
      />
      <DreamHelpPanel open={openModal === "help"} onClose={() => setOpenModal(null)} />
    </div>
  );
}
