import { useState, useEffect, useCallback, useRef, type CSSProperties } from "react";
import {
  dreamEnter,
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
import { DreamPrefsPane } from "./components/DreamPrefsPane";
import { DreamHelpPanel } from "./components/DreamHelpPanel";
import { DreamControlBar } from "./components/DreamControlBar";
import { DreamStageView } from "./components/DreamStageView";
import { isCurrentReplayRequest } from "./replaySelection";
import { Icon } from "../../shared/ui/UIKit";
import { classifyHttpError } from "../../shared/api/httpError";
import { getUIPref, setUIPref } from "../../shared/uiPreferences";
import { avatarStore } from "../../shared/avatars/store";
import type { DreamArchiveDetailResponse, DreamArchiveMetadata, DreamEntryMode } from "../../shared/api/dream-types";
import { getActiveCharacterName } from "../../shared/activeCharacter";
import {
  dreamFontFamily,
  dreamFontUrl,
  loadDreamAppearance,
  saveDreamAppearance,
  type DreamAppearance,
} from "../../shared/dreamAppearance";
import "../../features/dream/DreamTokens.css";
import { useI18n } from "../../shared/i18n";
import { isConfirmedDreamClose, isDreamResumeSuccess } from "./dreamWakeTransition";
import { useDreamLifecycle } from "./hooks/useDreamLifecycle";

type DreamSideTab = "flow" | "status" | "subconscious" | "replay";
type DreamModal = "prefs" | "help" | null;
type DreamTone = "day" | "night";

const SIDEBAR_MIN = 250;
const SIDEBAR_MAX = 480;
const SIDEBAR_DEFAULT = 380;

interface DreamWindowProps {
  mode?: "single" | "group";
  groupId?: string | null;
  groupRoster?: Record<string, { label: string; avatarDataUrl: string | null }>;
  characterAvatarDataUrl?: string | null;
  onClose: () => void;
}

export function DreamWindow({
  mode = "single",
  groupId = null,
  groupRoster = {},
  characterAvatarDataUrl = null,
  onClose,
}: DreamWindowProps) {
  const { t } = useI18n();
  const groupMode = mode === "group" && !!groupId;
  const { dreamState, stateError, refresh: refreshState } = useDreamState(mode, groupId);
  const [sideOpen, setSideOpen] = useState(true);
  const [sideTab, setSideTab] = useState<DreamSideTab>("flow");
  const [openModal, setOpenModal] = useState<DreamModal>(null);
  const [sidebarWidth, setSidebarWidth] = useState(() => getUIPref("dream.sidebarWidth", SIDEBAR_DEFAULT));
  const [tone, setTone] = useState<DreamTone>(() => getUIPref("dream.tone", "night"));
  const [entryMode, setEntryMode] = useState<DreamEntryMode>(() =>
    getUIPref<DreamEntryMode>("dream.entryMode", "sandbox"),
  );
  const [scenarioScriptId, setScenarioScriptId] = useState(() => getUIPref("dream.scenarioScriptId", "prison_demo"));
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
  const shellRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef(false);
  const replayRequestRef = useRef(0);
  const replayActive = replayViewActive;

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
  const singleChat = useDreamChat(handleExited);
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
    refreshState,
    onClose,
    onPendingWake,
  });
  useEffect(() => {
    closeHandlerRef.current = closeWindowOnce;
  }, [closeWindowOnce]);
  const dreamCharacterName = getActiveCharacterName();

  const openReplay = useCallback(async (item: DreamArchiveMetadata) => {
    const requestId = ++replayRequestRef.current;
    setSideTab("replay");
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

  const handleEnter = async () => {
    if (groupMode && !groupId) return;
    const scriptId = scenarioScriptId.trim();
    if (!groupMode && entryMode === "scenario" && !scriptId) {
      setPhaseError("剧本模式需要填写剧本 ID。");
      return;
    }
    setPhase("entering");
    setPhaseError(null);
    try {
      const resp = groupMode
        ? await dreamGroupEnter(groupId!)
        : await dreamEnter({
            dream_mode: entryMode,
            script_id: entryMode === "scenario" || entryMode === "rpg" ? scriptId : undefined,
          });
      console.debug("[Dream] dreamEnter response:", resp);
      if (!resp.ok) {
        console.debug("[Dream] dreamEnter rejected:", resp.error);
        setPhaseError(resp.error ?? "无法进入梦境");
        setPhase("ready");
        return;
      }
      await refreshState();
      addSystemMsg(groupMode ? t("groupDream.system.entered") : "— 坠入梦中 —");
      setPhase("active");
    } catch (e) {
      console.debug("[Dream] dreamEnter error:", e);
      const classified = classifyHttpError(e);
      if (classified.status === 409) {
        await refreshState();
        if (!groupMode) {
          setPhaseError(classified.message);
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
      } else if (classified.status === 503) {
        setPhaseError(`服务暂不可用（${classified.message}）`);
      } else {
        setPhaseError(`连接失败：${classified.message}`);
      }
      if (classified.status !== 409) setPhase("ready");
    }
  };

  const reportDreamTransitionFailure = useCallback(
    async (message: string) => {
      await refreshState();
      addSystemMsg(message);
    },
    [addSystemMsg, refreshState],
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
    addSystemMsg,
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
        await refreshState();
        return;
      }
      await reportDreamTransitionFailure(t("dream.wake.resumeUnconfirmed"));
    } catch {
      await reportDreamTransitionFailure(t("dream.wake.requestFailed"));
    }
  }, [dreamState?.dream_id, refreshState, reportDreamTransitionFailure, retentionDreamId, setPhaseError, t]);

  const handleRetentionLeave = useCallback(async () => {
    await handleConfirmWake();
  }, [handleConfirmWake]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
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
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeReplay, handleWake, openModal, replayActive]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current || !shellRef.current) return;
      const left = shellRef.current.getBoundingClientRect().left + 56;
      const next = e.clientX - left;
      const clamped = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, next));
      setSidebarWidth(clamped);
      setUIPref("dream.sidebarWidth", clamped);
    };
    const onUp = () => {
      dragRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const toggleSideTab = (tab: DreamSideTab) => {
    if (sideOpen && sideTab === tab) {
      setSideOpen(false);
      return;
    }
    setSideTab(tab);
    setSideOpen(true);
  };

  const startDividerDrag = () => {
    dragRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const inputDisabled =
    phase !== "active" || chatLoading || retentionText !== null || dreamState?.status === "DREAM_EXIT_REQUESTED";
  const sidebarPixels = sideOpen ? sidebarWidth : 0;
  const backgroundDataUrl = backgrounds[tone].dataUrl;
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

      <div
        ref={shellRef}
        className="dream-theme__shell"
        style={
          {
            "--dream-sidebar-w": `${sidebarPixels}px`,
            "--dream-divider-w": sideOpen ? "5px" : "0px",
          } as CSSProperties
        }
      >
        <DreamRibbon
          sideOpen={sideOpen}
          sideTab={sideTab}
          openModal={openModal}
          tone={tone}
          onTab={toggleSideTab}
          onModal={setOpenModal}
          onToneToggle={() =>
            setTone((t) => {
              const next = t === "day" ? "night" : "day";
              setUIPref("dream.tone", next);
              return next;
            })
          }
        />

        {sideOpen && (
          <>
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
            <div
              className="dream-theme__divider"
              onMouseDown={startDividerDrag}
              role="separator"
              aria-orientation="vertical"
              aria-label="调整梦境侧栏宽度"
            />
          </>
        )}

        <section className="dream-theme__chat" aria-label="梦境对话">
          {backgroundDataUrl && (
            <div
              className="dream-theme__chat-background"
              style={{ backgroundImage: `url("${backgroundDataUrl}")` }}
              aria-hidden="true"
            />
          )}
          {!replayActive && (
            <DreamControlBar dreamState={dreamState} phase={phase} herDataUrl={herAvatarDataUrl} onWake={handleWake} />
          )}

          <DreamStageView
            replayActive={replayActive}
            replayLoading={replayLoading}
            replayError={replayError}
            replayDetail={replayDetail}
            phase={phase}
            stateError={stateError}
            phaseError={phaseError}
            dreamState={dreamState}
            messages={messages}
            chatLoading={chatLoading}
            streamingActive={streamingActive}
            inputDisabled={inputDisabled}
            retentionText={retentionText}
            herDataUrl={herAvatarDataUrl}
            characterName={dreamCharacterName}
            mode={mode}
            roster={groupRoster}
            onCloseReplay={closeReplay}
            onEnter={handleEnter}
            onRetentionStay={handleRetentionStay}
            onRetentionLeave={handleRetentionLeave}
            onReplayExit={closeReplay}
            onSend={send}
          />
        </section>
      </div>

      <DreamPrefsPane
        open={openModal === "prefs"}
        dreamState={dreamState}
        mode={mode}
        groupId={groupId}
        groupRoster={groupRoster}
        entryMode={entryMode}
        scenarioScriptId={scenarioScriptId}
        appearance={appearance}
        onEntryModeChange={(mode) => {
          setEntryMode(mode);
          setUIPref("dream.entryMode", mode);
        }}
        onScenarioScriptIdChange={(scriptId) => {
          setScenarioScriptId(scriptId);
          setUIPref("dream.scenarioScriptId", scriptId);
        }}
        onAppearanceChange={updateAppearance}
        onClose={() => setOpenModal(null)}
      />
      <DreamHelpPanel open={openModal === "help"} onClose={() => setOpenModal(null)} />
    </div>
  );
}

function DreamRibbon({
  sideOpen,
  sideTab,
  openModal,
  tone,
  onTab,
  onModal,
  onToneToggle,
}: {
  sideOpen: boolean;
  sideTab: DreamSideTab;
  openModal: DreamModal;
  tone: DreamTone;
  onTab: (tab: DreamSideTab) => void;
  onModal: (modal: DreamModal) => void;
  onToneToggle: () => void;
}) {
  const { t } = useI18n();

  return (
    <nav className="dream-ribbon" aria-label="梦境导航">
      <RibbonButton label="聊天" icon="chat" iconSize={16} active decorative compact />
      <div className="dream-ribbon__separator" />
      <div className="dream-ribbon__group">
        <RibbonButton label="动向" icon="wind" active={sideOpen && sideTab === "flow"} onClick={() => onTab("flow")} />
        <RibbonButton
          label="状态"
          icon="pulse"
          active={sideOpen && sideTab === "status"}
          onClick={() => onTab("status")}
        />
        <RibbonButton
          label="潜意识"
          icon="sparkle"
          active={sideOpen && sideTab === "subconscious"}
          onClick={() => onTab("subconscious")}
        />
        <RibbonButton
          label={t("dreamReplay.title")}
          icon="bookmark"
          active={sideOpen && sideTab === "replay"}
          onClick={() => onTab("replay")}
        />
      </div>
      <div className="dream-ribbon__spacer" />
      <div className="dream-ribbon__group">
        <RibbonButton
          label="偏好"
          icon="settings"
          active={openModal === "prefs"}
          onClick={() => onModal(openModal === "prefs" ? null : "prefs")}
        />
        <RibbonButton
          label="帮助"
          icon="spec"
          active={openModal === "help"}
          onClick={() => onModal(openModal === "help" ? null : "help")}
        />
        <RibbonButton
          label={tone === "day" ? "夜间" : "日间"}
          icon={tone === "day" ? "mood" : "sparkle"}
          active={false}
          onClick={onToneToggle}
        />
      </div>
    </nav>
  );
}

function RibbonButton({
  label,
  icon,
  iconSize = 18,
  active,
  decorative = false,
  compact = false,
  onClick,
}: {
  label: string;
  icon: string;
  iconSize?: number;
  active: boolean;
  decorative?: boolean;
  compact?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={`dream-ribbon__button${active ? " is-active" : ""}${compact ? " is-compact" : ""}`}
      aria-label={label}
      title={label}
      aria-disabled={decorative || undefined}
      onClick={onClick}
    >
      <Icon name={icon} size={iconSize} />
    </button>
  );
}
