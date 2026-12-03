import type { DreamArchiveDetailResponse, DreamState } from "../../../shared/api/dream-types";
import type { DreamMessage } from "../../../shared/api/dream-types";
import { DreamChatPanel } from "./DreamChatPanel";
import { DreamReplayTranscript } from "./DreamReplayTranscript";
import { RpgDreamPanel } from "./RpgDreamPanel";
import { useI18n } from "../../../shared/i18n";

type DreamPhase = "loading" | "ready" | "entering" | "active" | "ended";
type DreamMode = "single" | "group";

interface DreamStageViewProps {
  replayActive: boolean;
  replayLoading: boolean;
  replayError: boolean;
  replayDetail: DreamArchiveDetailResponse | null;
  phase: DreamPhase;
  stateError: string | null;
  phaseError: string | null;
  dreamState: DreamState | null;
  messages: DreamMessage[];
  chatLoading: boolean;
  streamingActive: boolean;
  inputDisabled: boolean;
  retentionText: string | null;
  herDataUrl: string | null;
  characterName: string;
  mode: DreamMode;
  roster: Record<string, { label: string; avatarDataUrl: string | null }>;
  onCloseReplay: () => void;
  onEnter: () => void;
  onRetentionStay: () => void;
  onRetentionLeave: () => void;
  onReplayExit: () => void;
  onSend: (text: string) => void | Promise<void>;
}

/** Pure stage presentation; DreamWindow remains the sole owner of lifecycle and replay state. */
export function DreamStageView({
  replayActive,
  replayLoading,
  replayError,
  replayDetail,
  phase,
  stateError,
  phaseError,
  dreamState,
  messages,
  chatLoading,
  streamingActive,
  inputDisabled,
  retentionText,
  herDataUrl,
  characterName,
  mode,
  roster,
  onCloseReplay,
  onEnter,
  onRetentionStay,
  onRetentionLeave,
  onReplayExit,
  onSend,
}: DreamStageViewProps) {
  const { t } = useI18n();
  if (replayActive) {
    if (replayLoading) {
      return (
        <div className="dream-theme__stage">
          <span
            className="mono"
            style={{
              fontSize: "calc(11px * var(--dream-theme-font-scale, 1))",
              color: "var(--dt-ink-3)",
              letterSpacing: 1.5,
            }}
          >
            {t("common.loading")}…
          </span>
        </div>
      );
    }
    if (replayError) {
      return (
        <div className="dream-theme__stage dream-theme__stage--ready">
          <div className="dream-theme__ready-copy">
            <div className="dream-theme__ready-kicker">REPLAY</div>
            <div className="dream-theme__ready-title">{t("dreamReplay.loadFailed")}</div>
          </div>
          <button type="button" className="dream-theme__enter" onClick={onCloseReplay}>
            {t("dreamReplay.returnToCurrent")}
          </button>
        </div>
      );
    }
    return replayDetail ? (
      <DreamReplayTranscript
        detail={replayDetail}
        herDataUrl={herDataUrl}
        characterName={characterName}
        onExit={onReplayExit}
      />
    ) : null;
  }

  if (phase === "loading") {
    return (
      <div className="dream-theme__stage">
        {stateError ? (
          <div
            className="mono"
            style={{
              fontSize: "calc(11px * var(--dream-theme-font-scale, 1))",
              color: "oklch(0.52 0.14 20)",
              letterSpacing: 1,
            }}
          >
            连接失败：{stateError}
          </div>
        ) : (
          <span
            className="mono"
            style={{
              fontSize: "calc(11px * var(--dream-theme-font-scale, 1))",
              color: "var(--dt-ink-3)",
              letterSpacing: 1.5,
            }}
          >
            {t("common.loading")}…
          </span>
        )}
      </div>
    );
  }

  if (phase === "ready") {
    return (
      <div className="dream-theme__stage dream-theme__stage--ready">
        <div className="dream-theme__ready-copy">
          <div className="dream-theme__ready-kicker">DREAM ENTRANCE</div>
          <div className="dream-theme__ready-title">梦境入口已经打开</div>
          <div className="dream-theme__ready-text">进入后，对话会暂时停在更轻、更慢的地方。</div>
        </div>
        {phaseError && (
          <div
            className="mono"
            style={{
              fontSize: "calc(11px * var(--dream-theme-font-scale, 1))",
              color: "oklch(0.52 0.14 20)",
              letterSpacing: 1,
            }}
          >
            {phaseError}
          </div>
        )}
        <button type="button" className="dream-theme__enter" onClick={onEnter}>
          进入梦境
        </button>
      </div>
    );
  }

  if (phase === "entering") {
    return (
      <div className="dream-theme__stage">
        <span
          className="mono"
          style={{
            fontSize: "calc(11px * var(--dream-theme-font-scale, 1))",
            color: "var(--dt-ink-3)",
            letterSpacing: 1.5,
          }}
        >
          坠入中…
        </span>
      </div>
    );
  }

  return (
    <>
      {(phase === "active" || phase === "ended") && (
        <>
          {(dreamState?.dream_mode ?? dreamState?.mode) === "rpg" ? (
            <RpgDreamPanel disabled={phase === "ended" || retentionText !== null} />
          ) : (
            <DreamChatPanel
              messages={messages}
              loading={chatLoading}
              streamingActive={streamingActive}
              inputDisabled={inputDisabled || retentionText !== null}
              herDataUrl={herDataUrl}
              mode={mode}
              roster={roster}
              speakerName={characterName}
              onSend={onSend}
              endedMessage={phase === "ended" ? "梦境已关闭。按 WAKE 醒来。" : undefined}
            />
          )}
          {retentionText !== null && (
            <div className="dream-theme__retention-bar">
              <button
                type="button"
                className="dream-theme__retention-btn dream-theme__retention-btn--stay"
                onClick={onRetentionStay}
              >
                留下
              </button>
              <button
                type="button"
                className="dream-theme__retention-btn dream-theme__retention-btn--leave"
                onClick={onRetentionLeave}
              >
                还是要醒来
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
