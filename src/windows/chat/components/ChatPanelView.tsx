import type { Dispatch, SetStateAction, RefObject } from "react";
import type { AvatarConfig } from "../../../shared/avatars/store";
import type { VoiceInputHandle } from "../../../shared/voice/useVoiceInput";

import { BubbleContextMenu, deletableBubbleTurn } from "./BubbleContextMenu";

import { ChatMessageList } from "./ChatMessageList";
import { ChatComposerBar } from "./ChatComposerBar";
import { ChatDragOverlay } from "./ChatDragOverlay";
import { ChatArtifactPreview } from "./ChatArtifactPreview";

import { BreathingAvatar } from "./ChatAvatar";

import { mainLayoutGrid, type ChatMsg, type HistoryStatus } from "../chatPanelUtils";

import { type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Tag, Btn } from "../../../shared/ui/UIKit";
import { MOOD_HUE, MOOD_LABEL_EN, FOCUS_LABEL_EN } from "../../../shared/ui/UIKit";

import { TurnReasoningCache } from "../../../shared/api/turnReasoningState";

import { chatThemeFontSize } from "../../../shared/chatAppearance";
import { useI18n } from "../../../shared/i18n";
import { useDesignMounts } from "../../../shared/design-mod/mounts";

import type { ChatArtifactPayload } from "../../../shared/api/types";

import type { MainLayoutId } from "../../../shared/layout/contract";

import { type DraftAttachment } from "../draftAttachments";

import { ChatRequests } from "../chatRequests";

interface Context {
  state: any;
  characterAvatarDataUrl: any;
  avatars: AvatarConfig;
  chatFontSize: any;
  compactLayout: boolean;
  mainLayout: any;
  hidden: any;
  rootRef: RefObject<HTMLDivElement | null>;
  headerVisible: any;
  engine: any;
  language: "zh-CN" | "en-US";
  onOpenPrefs: any;
  messages: ChatMsg[];
  historyStatus: HistoryStatus;
  artifactNotice: string | null;
  chatOpacity: any;
  chatRequests: ChatRequests;
  historyRetryCountdown: number | null;
  init: (refreshOnly?: boolean) => Promise<void>;
  isLoadingMore: boolean;
  loadMore: () => Promise<void>;
  loadMoreError: "network" | "unauthorized" | "malformed" | null;
  loading: boolean;
  onBubbleContextMenu: (msg: ChatMsg, x: number, y: number) => void;
  onDownloadArtifact: (item: ChatArtifactPayload) => Promise<void>;
  onPreviewArtifact: (item: ChatArtifactPayload) => Promise<void>;
  onScroll: () => void;
  preparing: boolean;
  reasoningCache: TurnReasoningCache;
  reasoningStarts: Set<string>;
  reasoningVisible: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  send: (retry?: ChatMsg) => Promise<void>;
  showEmotionAccent: any;
  showEmotionLabel: any;
  t: ReturnType<typeof useI18n>["t"];
  toolActivityVisible: boolean;
  ttsEnabled: boolean;
  typing: boolean;
  wakeLoading: boolean;
  artifactPreview: { filename: string; html: string } | null;
  setArtifactPreview: Dispatch<SetStateAction<{ filename: string; html: string } | null>>;
  ctxMenu: { msg: ChatMsg; x: number; y: number } | null;
  onReplyToMsg: (msg: ChatMsg) => void;
  setDeleteTurn: Dispatch<SetStateAction<string | undefined>>;
  setCtxMenu: Dispatch<SetStateAction<{ msg: ChatMsg; x: number; y: number } | null>>;
  onCopyMsg: (msg: ChatMsg) => void;
  archiveRequest: any;
  attachments: DraftAttachment[];
  controlRereadDates: RefObject<boolean>;
  deleteTurn: string | undefined;
  deletedLocalIds: RefObject<Set<string>>;
  draftError: string | null;
  handleMicClick: () => Promise<void>;
  hiddenTurns: RefObject<Set<string>>;
  input: string;
  onClickAttach: () => Promise<void>;
  onClickImage: () => Promise<void>;
  onInputChange: (v: string) => void;
  onOpenRoom: any;
  pasteAttachments: (files: File[]) => Promise<void>;
  rawSetMessages: Dispatch<SetStateAction<ChatMsg[]>>;
  refreshHistory: RefObject<() => void>;
  replyTarget: { text: string; time: number; messageId?: string } | null;
  retireStoppedRequest: (requestId: string) => void;
  setAttachments: Dispatch<SetStateAction<DraftAttachment[]>>;
  setDraftError: Dispatch<SetStateAction<string | null>>;
  setReplyTarget: Dispatch<SetStateAction<{ text: string; time: number; messageId?: string } | null>>;
  setShowAttachMenu: Dispatch<SetStateAction<boolean>>;
  setStopButtonMount: Dispatch<SetStateAction<HTMLSpanElement | null>>;
  showAttachMenu: boolean;
  stopButtonMount: HTMLSpanElement | null;
  voice: VoiceInputHandle;
  isDraggingOver: boolean;
}
export function ChatPanelView({
  state,
  characterAvatarDataUrl,
  avatars,
  chatFontSize,
  compactLayout,
  mainLayout,
  hidden,
  rootRef,
  headerVisible,
  engine,
  language,
  onOpenPrefs,
  messages,
  historyStatus,
  artifactNotice,
  chatOpacity,
  chatRequests,
  historyRetryCountdown,
  init,
  isLoadingMore,
  loadMore,
  loadMoreError,
  loading,
  onBubbleContextMenu,
  onDownloadArtifact,
  onPreviewArtifact,
  onScroll,
  preparing,
  reasoningCache,
  reasoningStarts,
  reasoningVisible,
  scrollRef,
  send,
  showEmotionAccent,
  showEmotionLabel,
  t,
  toolActivityVisible,
  ttsEnabled,
  typing,
  wakeLoading,
  artifactPreview,
  setArtifactPreview,
  ctxMenu,
  onReplyToMsg,
  setDeleteTurn,
  setCtxMenu,
  onCopyMsg,
  archiveRequest,
  attachments,
  controlRereadDates,
  deleteTurn,
  deletedLocalIds,
  draftError,
  handleMicClick,
  hiddenTurns,
  input,
  onClickAttach,
  onClickImage,
  onInputChange,
  onOpenRoom,
  pasteAttachments,
  rawSetMessages,
  refreshHistory,
  replyTarget,
  retireStoppedRequest,
  setAttachments,
  setDraftError,
  setReplyTarget,
  setShowAttachMenu,
  setStopButtonMount,
  showAttachMenu,
  stopButtonMount,
  voice,
  isDraggingOver,
}: Context) {
  const currentHue = MOOD_HUE[state.mood];
  const herDataUrl = characterAvatarDataUrl ?? avatars.her.dataUrl;
  const youDataUrl = avatars.you.dataUrl;
  const youVisible = avatars.you.visible;
  const fontSizes = { assistant: chatFontSize, user: chatFontSize };
  const resolvedMainLayout: MainLayoutId = compactLayout ? "stack" : mainLayout;
  const isSideComposer = resolvedMainLayout === "workbench";
  const isHud = resolvedMainLayout === "hud";
  const { mounts: designMounts } = useDesignMounts();
  const designRegion = (id: "chat.header" | "chat.transcript" | "chat.composer", content: ReactNode) => {
    const mount = designMounts[id];
    return mount ? createPortal(hidden ? <div hidden>{content}</div> : content, mount, `design-${id}`) : content;
  };

  return (
    <div
      ref={rootRef}
      className="chat-panel"
      data-main-layout={resolvedMainLayout}
      style={{
        position: "relative",
        height: "100%",
        minHeight: 0,
        minWidth: 0,
        background: avatars.chatBackground?.dataUrl ? "transparent" : "var(--paper)",
        overflow: "hidden",
        ...mainLayoutGrid(resolvedMainLayout),
        ...(hidden ? { display: "none" } : {}),
      }}
    >
      {/* HEADER */}
      {designRegion(
        "chat.header",
        headerVisible && (
          <div
            data-chat-region="header"
            style={{
              gridArea: "header",
              minWidth: 0,
              padding: "20px 28px 14px",
              borderBottom: "1px solid var(--paper-edge)",
              ...(isHud
                ? {
                    borderRight: "1px solid var(--paper-edge)",
                    borderBottom: "none",
                    overflowY: "auto",
                  }
                : {}),
              background: avatars.chatBackground?.dataUrl ? "oklch(from var(--paper) l c h / 0.75)" : "var(--paper)",
              display: "flex",
              alignItems: "flex-start",
              gap: 16,
            }}
          >
            <BreathingAvatar engine={engine} hue={currentHue} size={50} dataUrl={herDataUrl} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <h1
                  className="serif"
                  style={{
                    margin: 0,
                    fontSize: chatThemeFontSize(28),
                    fontWeight: 600,
                    color: "var(--ink)",
                    letterSpacing: -0.4,
                  }}
                >
                  对话
                </h1>
                <span
                  className="mono"
                  style={{
                    fontSize: chatThemeFontSize(10.5),
                    color: "var(--ink-3)",
                    letterSpacing: 1.3,
                  }}
                >
                  CHAPTER ·{" "}
                  {new Date()
                    .toLocaleDateString(language, {
                      month: "long",
                      day: "numeric",
                    })
                    .toUpperCase()}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  marginTop: 6,
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <Tag hue={currentHue}>{MOOD_LABEL_EN[state.mood]}</Tag>
                <Tag variant="outline">{FOCUS_LABEL_EN[state.focus] || state.focus.toUpperCase()}</Tag>
                <Tag variant="outline" hue={state.presence === "active" ? 145 : state.presence === "idle" ? 80 : 30}>
                  {state.presence.toUpperCase()}
                </Tag>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-end",
                gap: 4,
              }}
            >
              <Btn icon="settings" dense onClick={onOpenPrefs}>
                偏好
              </Btn>
              <span
                className="mono"
                style={{
                  fontSize: chatThemeFontSize(9.5),
                  color: "var(--ink-4)",
                  letterSpacing: 1.4,
                }}
              >
                {messages.filter((m) => m.role === "user" || m.role === "assistant").length} ENTRIES
              </span>
              {historyStatus.kind === "loading" && (
                <span
                  className="mono"
                  style={{
                    fontSize: chatThemeFontSize(9),
                    color: "var(--ink-4)",
                    letterSpacing: 1,
                  }}
                >
                  载入中…
                </span>
              )}
              {historyStatus.kind === "error" && (
                <span
                  className="mono"
                  title={historyStatus.detail}
                  style={{
                    fontSize: chatThemeFontSize(9),
                    color: "oklch(0.52 0.14 20)",
                    letterSpacing: 1,
                    cursor: "default",
                  }}
                >
                  历史 ·{" "}
                  {historyStatus.category === "network"
                    ? "网络错误"
                    : historyStatus.category === "unauthorized"
                      ? historyStatus.statusCode != null
                        ? String(historyStatus.statusCode)
                        : "401"
                      : "格式异常"}
                </span>
              )}
            </div>
          </div>
        ),
      )}

      {/* MESSAGES */}
      {designRegion(
        "chat.transcript",
        <ChatMessageList
          {...{
            artifactNotice,
            avatars,
            chatOpacity,
            chatRequests,
            currentHue,
            engine,
            fontSizes,
            herDataUrl,
            hidden,
            historyRetryCountdown,
            historyStatus,
            init,
            isHud,
            isLoadingMore,
            loadMore,
            loadMoreError,
            loading,
            messages,
            onBubbleContextMenu,
            onDownloadArtifact,
            onPreviewArtifact,
            onScroll,
            preparing,
            reasoningCache,
            reasoningStarts,
            reasoningVisible,
            scrollRef,
            send,
            showEmotionAccent,
            showEmotionLabel,
            t,
            toolActivityVisible,
            ttsEnabled,
            typing,
            wakeLoading,
            youDataUrl,
            youVisible,
          }}
        />,
      )}

      <ChatArtifactPreview
        artifactPreview={artifactPreview}
        onClose={() => setArtifactPreview(null)}
        closeLabel={t("chat.artifacts.close")}
      />
      {/* 气泡右键菜单：cc-tasks/36，全局单例，onMouseDown stopPropagation 避免点击项时被外部关闭逻辑抢先卸载 */}
      {ctxMenu && (
        <BubbleContextMenu x={ctxMenu.x} y={ctxMenu.y}>
          <button
            onClick={() => onReplyToMsg(ctxMenu.msg)}
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              padding: "8px 10px",
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: "var(--ink)",
              borderRadius: "var(--radius-sm)",
              fontFamily: "inherit",
              fontSize: chatThemeFontSize(12.5),
            }}
            onMouseEnter={(e) => ((e.currentTarget as any).style.background = "var(--paper-3)")}
            onMouseLeave={(e) => ((e.currentTarget as any).style.background = "transparent")}
          >
            {t("chat.contextMenu.reply")}
          </button>
          <button
            disabled={!deletableBubbleTurn(messages.find((item) => item.id === ctxMenu.msg.id) ?? ctxMenu.msg)}
            title={
              deletableBubbleTurn(messages.find((item) => item.id === ctxMenu.msg.id) ?? ctxMenu.msg)
                ? undefined
                : t("chat.control.deleteUnavailable")
            }
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              padding: "8px 10px",
              background: "transparent",
              border: 0,
              color: "var(--ink)",
              font: "inherit",
              cursor: "pointer",
            }}
            onClick={() => {
              setDeleteTurn(deletableBubbleTurn(messages.find((item) => item.id === ctxMenu.msg.id) ?? ctxMenu.msg));
              setCtxMenu(null);
            }}
          >
            {t("chat.control.delete")}
          </button>
          <button
            onClick={() => onCopyMsg(ctxMenu.msg)}
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              padding: "8px 10px",
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: "var(--ink)",
              borderRadius: "var(--radius-sm)",
              fontFamily: "inherit",
              fontSize: chatThemeFontSize(12.5),
            }}
            onMouseEnter={(e) => ((e.currentTarget as any).style.background = "var(--paper-3)")}
            onMouseLeave={(e) => ((e.currentTarget as any).style.background = "transparent")}
          >
            {t("chat.contextMenu.copy")}
          </button>
        </BubbleContextMenu>
      )}

      {/* INPUT */}
      {designRegion(
        "chat.composer",
        <ChatComposerBar
          {...{
            archiveRequest,
            attachments,
            avatars,
            chatFontSize,
            compactLayout,
            controlRereadDates,
            currentHue,
            deleteTurn,
            deletedLocalIds,
            draftError,
            handleMicClick,
            hidden,
            hiddenTurns,
            input,
            isHud,
            isSideComposer,
            loading,
            messages,
            onClickAttach,
            onClickImage,
            onInputChange,
            onOpenRoom,
            pasteAttachments,
            preparing,
            rawSetMessages,
            refreshHistory,
            replyTarget,
            retireStoppedRequest,
            send,
            setAttachments,
            setDeleteTurn,
            setDraftError,
            setReplyTarget,
            setShowAttachMenu,
            setStopButtonMount,
            showAttachMenu,
            state,
            stopButtonMount,
            t,
            voice,
          }}
        />,
      )}

      <ChatDragOverlay isDraggingOver={isDraggingOver} />
    </div>
  );
}
