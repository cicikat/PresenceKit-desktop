// Composer region (extracted from ChatPanel.tsx, Phase 2).
// Receives the panel scope as props; markup is verbatim.
import type { ChatMsg } from "../chatPanelUtils";
import type { DraftAttachment } from "../draftAttachments";
import { truncateForPreview } from "../chatPanelUtils";
import { ConversationControls } from "./ConversationControls";
import { visibleConversationMessages, type ConversationState } from "../../../shared/api/conversation";
import { Icon } from "../../../shared/ui/UIKit";
import { chatThemeFontSize } from "../../../shared/chatAppearance";

export function ChatComposerBar(props: any) {
  const {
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
  } = props;
  return (
    <div
      data-chat-region="composer"
      style={{
        gridArea: "composer",
        position: "relative",
        minWidth: 0,
        padding: 18,
        borderTop: isSideComposer ? "none" : "1px solid var(--paper-edge)",
        borderLeft: isSideComposer ? "1px solid var(--paper-edge)" : "none",
        background: avatars.chatBackground?.dataUrl ? "oklch(from var(--paper-2) l c h / 0.85)" : "var(--paper-2)",
        ...(isSideComposer ? { overflowY: "auto" } : {}),
        ...(isHud ? { borderRight: "1px solid var(--paper-edge)" } : {}),
      }}
    >
      <ConversationControls
        stopButtonMount={stopButtonMount}
        archiveRequest={archiveRequest}
        pendingRequests={messages
          .filter((item: ChatMsg) => item.delivery === "sending" || item.delivery === "processing")
          .map((item: ChatMsg) => item.id)}
        deleteTurn={deleteTurn}
        clearDelete={() => setDeleteTurn(undefined)}
        onRefresh={() => {
          controlRereadDates.current = true;
          refreshHistory.current();
        }}
        onStopped={(requestId) => {
          retireStoppedRequest(requestId);
          refreshHistory.current();
        }}
        onSnapshot={(snapshot: ConversationState) => {
          for (const request of snapshot.withdrawn_requests ?? []) {
            retireStoppedRequest(request);
            deletedLocalIds.current.add(request);
          }
          for (const item of snapshot.recent_terminal ?? []) retireStoppedRequest(item.request_id);
          hiddenTurns.current = new Set(snapshot.visibility.filter((item) => item.hidden).map((item) => item.turn_id));
          rawSetMessages((previous: ChatMsg[]) => {
            for (const item of previous)
              if (item.turnId && hiddenTurns.current.has(item.turnId)) {
                deletedLocalIds.current.add(item.id);
                if (item.wsMsgId) deletedLocalIds.current.add(item.wsMsgId);
              }
            return visibleConversationMessages(previous, hiddenTurns.current, deletedLocalIds.current);
          });
        }}
      />
      {(attachments.length > 0 || preparing || draftError) && (
        <div className="chat-attachment-tray" aria-label={t("chat.attachments.pending")}>
          {attachments.map((item: DraftAttachment) => (
            <div key={item.id} className="chat-attachment-card">
              {item.preview ? <img src={item.preview} alt={item.filename} /> : <Icon name="attach" size={24} />}
              {!item.preview && <span title={item.filename}>{item.filename}</span>}
              <button
                onClick={() =>
                  setAttachments((current: DraftAttachment[]) =>
                    current.filter((draft: DraftAttachment) => draft.id !== item.id),
                  )
                }
                aria-label={t("chat.attachments.remove")}
                title={t("chat.attachments.remove")}
              >
                ×
              </button>
            </div>
          ))}
          {preparing && <span role="status">{t("common.loading")}</span>}
          {draftError && (
            <div
              role="alert"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                width: "100%",
              }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>{draftError}</span>
              <button
                type="button"
                onClick={() => setDraftError(null)}
                aria-label={t("chat.attachments.dismiss")}
                title={t("chat.attachments.dismiss")}
                style={{
                  flexShrink: 0,
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  padding: "4px 8px",
                  fontSize: 20,
                }}
              >
                ×
              </button>
            </div>
          )}
        </div>
      )}
      {replyTarget && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 12px",
            marginBottom: 10,
            background: "var(--paper)",
            border: "1px solid var(--paper-edge)",
            borderLeft: `3px solid oklch(0.55 0.13 ${currentHue})`,
            borderRadius: "var(--radius-sm)",
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: chatThemeFontSize(11.5),
              color: "var(--ink-3)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {truncateForPreview(replyTarget.text)}
          </div>
          <button
            onClick={() => setReplyTarget(null)}
            title={t("chat.replyPreview.cancel")}
            aria-label={t("chat.replyPreview.cancel")}
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: "var(--ink-3)",
              fontSize: 16,
              lineHeight: 1,
              padding: 4,
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>
      )}
      {showAttachMenu && (
        <div
          style={{
            position: "absolute",
            bottom: "100%",
            left: 18,
            marginBottom: 8,
            background: "var(--paper)",
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-md)",
            padding: 6,
            minWidth: 200,
            boxShadow: "0 12px 32px oklch(0.30 0.04 60 / 0.20)",
            zIndex: 10,
          }}
        >
          {(
            [
              ["attach", "附加文件", "PDF · Word · Excel · CSV · PPT · 文本", "doc"],
              ["attach", "插入图片", ".png .jpg .gif .webp", "img"],
              ["video", "视频通话", "进入她的空间", "room"],
            ] as [string, string, string, string][]
          ).map(([icon, label, sub, action]) => (
            <button
              key={label}
              onClick={
                action === "doc"
                  ? onClickAttach
                  : action === "img"
                    ? onClickImage
                    : action === "room"
                      ? () => {
                          setShowAttachMenu(false);
                          onOpenRoom?.();
                        }
                      : () => setShowAttachMenu(false)
              }
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                width: "100%",
                padding: "8px 10px",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                color: "var(--ink)",
                textAlign: "left",
                borderRadius: "var(--radius-sm)",
                fontFamily: "inherit",
              }}
              onMouseEnter={(e) => ((e.currentTarget as any).style.background = "var(--paper-3)")}
              onMouseLeave={(e) => ((e.currentTarget as any).style.background = "transparent")}
            >
              <Icon name={icon} size={16} />
              <div>
                <div style={{ fontSize: chatThemeFontSize(12.5), fontWeight: 500 }}>{label}</div>
                <div
                  className="mono"
                  style={{
                    fontSize: chatThemeFontSize(9.5),
                    color: "var(--ink-3)",
                    letterSpacing: 0.8,
                  }}
                >
                  {sub}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
      <div
        className={`chat-composer-row${compactLayout ? " chat-composer-row--compact" : ""}`}
        style={{ display: "flex", gap: 10, alignItems: "flex-end" }}
      >
        <button
          onClick={() => void handleMicClick()}
          title={voice.isRecording ? "点击停止录音" : "语音输入 (Alt+1)"}
          aria-label={voice.isRecording ? "点击停止录音" : "语音输入 (Alt+1)"}
          style={{
            width: 44,
            height: 44,
            borderRadius: "var(--radius-md)",
            background: voice.isRecording ? "oklch(0.55 0.18 25)" : "var(--paper)",
            color: voice.isRecording ? "#fff" : "var(--ink)",
            border: "1px solid var(--paper-edge)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            transition: "all 0.15s",
            animation: voice.isRecording ? "mic-pulse 1.2s ease-in-out infinite" : "none",
          }}
        >
          <Icon name="mic" size={18} />
        </button>
        <button
          onClick={() => setShowAttachMenu((s: boolean) => !s)}
          title="更多操作"
          aria-label="更多操作"
          style={{
            width: 44,
            height: 44,
            borderRadius: "var(--radius-md)",
            background: showAttachMenu ? "var(--ink)" : "var(--paper)",
            color: showAttachMenu ? "var(--paper)" : "var(--ink)",
            border: "1px solid var(--paper-edge)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            transition: "all 0.15s",
          }}
        >
          <Icon name="plus" size={18} />
        </button>
        <textarea
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files);
            if (files.length) {
              e.preventDefault();
              void pasteAttachments(files);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="写点什么…"
          rows={1}
          style={{
            flex: 1,
            resize: "none",
            width: "100%",
            minWidth: 0,
            padding: "11px 14px",
            borderRadius: "var(--radius-md)",
            background: "var(--paper)",
            border: "1px solid var(--paper-edge)",
            color: "var(--ink)",
            fontSize: chatFontSize,
            fontFamily: "var(--font-serif)",
            outline: "none",
            minHeight: 44,
            maxHeight: 120,
            lineHeight: 1.5,
          }}
        />
        <span ref={setStopButtonMount} style={{ display: "contents" }} />
        <button
          onClick={() => void send()}
          disabled={preparing || (!input.trim() && !attachments.length)}
          style={{
            height: 44,
            padding: "0 18px",
            borderRadius: "var(--radius-md)",
            background: "var(--accent)",
            color: "var(--paper)",
            border: "none",
            fontWeight: 600,
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: chatThemeFontSize(13),
            display: "flex",
            alignItems: "center",
            gap: 6,
            letterSpacing: 0.5,
          }}
        >
          <Icon name="send" size={15} /> 寄出
        </button>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginTop: 8,
        }}
      >
        {state.wantToSpeak && (
          <span
            className="mono"
            style={{
              fontSize: chatThemeFontSize(9.5),
              color: `oklch(0.45 0.12 ${currentHue})`,
              letterSpacing: 1.2,
            }}
          >
            · 他想说什么…
          </span>
        )}
      </div>
    </div>
  );
}
