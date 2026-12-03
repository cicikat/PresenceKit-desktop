import { memo } from "react";
import { TypingDots } from "../../../../shared/ui/TypingDots";
import { normalizeChatDisplayText } from "../../../../shared/chat/chatDisplay";
import { renderInlineStyled } from "../../../../shared/chat/inlineStyle";
import { chatThemeFontSize } from "../../../../shared/chatAppearance";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ChatMsg {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  time: number;
  speakerId?: string; // char_id; absent = owner (right bubble)
  wsMsgId?: string;
  isStreaming?: boolean;
  streamingDone?: boolean;
}

export interface RosterEntry {
  label: string;
  avatarDataUrl: string | null;
}

// ── Streaming content renderer ────────────────────────────────────────────────

function renderStreamingContent(text: string, isDone: boolean) {
  if (!text) return isDone ? null : <TypingDots color="var(--ink-3)" />;
  return (
    <>
      {renderInlineStyled(normalizeChatDisplayText(text))}
      {!isDone && (
        <span
          style={{
            opacity: 0.6,
            animation: "streaming-cursor-blink 0.8s step-end infinite",
          }}
        >
          ▌
        </span>
      )}
    </>
  );
}

// ── Avatar placeholder ────────────────────────────────────────────────────────

export function CharAvatar({ entry, size = 32 }: { entry: RosterEntry | undefined; size?: number }) {
  if (entry?.avatarDataUrl) {
    return (
      <img
        src={entry.avatarDataUrl}
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          objectFit: "cover",
          flexShrink: 0,
        }}
      />
    );
  }
  const initial = (entry?.label ?? "?")[0].toUpperCase();
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        flexShrink: 0,
        background: "oklch(0.85 0.07 210)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: size * 0.44,
        fontWeight: 600,
        color: "oklch(0.28 0.09 210)",
        fontFamily: "var(--font-serif)",
      }}
    >
      {initial}
    </div>
  );
}

// ── Bubble ────────────────────────────────────────────────────────────────────

export const GroupBubble = memo(function GroupBubble({
  msg,
  showLabel,
  rosterEntry,
  fontSize,
}: {
  msg: ChatMsg;
  showLabel: boolean;
  rosterEntry: RosterEntry | undefined;
  fontSize: number;
}) {
  if (msg.role === "system") {
    return (
      <div style={{ textAlign: "center", padding: "6px 0" }}>
        <span
          className="mono"
          style={{
            fontSize: chatThemeFontSize(10),
            color: "var(--ink-4)",
            letterSpacing: 0.8,
          }}
        >
          {msg.text}
        </span>
      </div>
    );
  }

  const isOwner = !msg.speakerId;

  if (isOwner) {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          padding: "3px 0",
        }}
      >
        <div
          style={{
            maxWidth: "76%",
            padding: "9px 13px",
            background: "var(--ink)",
            color: "var(--paper)",
            borderRadius: "6px 6px 1px 6px",
            fontSize,
            lineHeight: 1.55,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            wordBreak: "break-word",
            boxShadow: "0 2px 8px oklch(0.25 0.04 60 / 0.14)",
          }}
        >
          {renderInlineStyled(normalizeChatDisplayText(msg.text))}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        padding: "3px 0",
        alignItems: "flex-start",
      }}
    >
      <div style={{ paddingTop: showLabel ? 20 : 4, flexShrink: 0 }}>
        <CharAvatar entry={rosterEntry} size={32} />
      </div>
      <div style={{ flex: 1, maxWidth: "calc(100% - 48px)" }}>
        {showLabel && (
          <div
            className="mono"
            style={{
              fontSize: chatThemeFontSize(9),
              color: "var(--ink-3)",
              letterSpacing: 1.2,
              marginBottom: 3,
            }}
          >
            {(rosterEntry?.label ?? msg.speakerId!).toUpperCase()}
          </div>
        )}
        <div
          style={{
            display: "inline-block",
            maxWidth: "100%",
            padding: "9px 13px",
            background: "var(--paper-2)",
            borderLeft: "3px solid oklch(0.55 0.13 210)",
            border: "1px solid var(--paper-edge)",
            borderRadius: "2px 6px 6px 2px",
            fontSize,
            lineHeight: 1.6,
            color: "var(--ink)",
            fontFamily: "var(--font-serif)",
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            wordBreak: "break-word",
          }}
        >
          {msg.isStreaming
            ? renderStreamingContent(msg.text, msg.streamingDone ?? false)
            : renderInlineStyled(normalizeChatDisplayText(msg.text))}
        </div>
      </div>
    </div>
  );
});
