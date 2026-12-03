import { WorkspaceBackButton } from "../../../shared/ui/WorkspaceBackButton";
import { GroupSettingsPanel } from "./group/GroupSettingsPanel";
import { CharAvatar, GroupBubble, type ChatMsg, type RosterEntry } from "./group/GroupMessageView";
import { setBoundedMapEntry, splitReply } from "./group/groupStreamUtils";
/* ============================================================
 * GroupChatPanel — 多角色群聊面板 (spec-10 §4)
 * 复用 ChatPanel 的流式引擎范式（streamingLocalIdRef / streamingTextRef /
 * replaceStreamingBubbleWithParts），差异仅在 speakerId 维度。
 * ============================================================ */

import { useState, useEffect, useRef, useCallback } from "react";
import { getClientConfig } from "../../../shared/api/config";
import { wsClient } from "../../../shared/api/ws";
import { notifyOnMessage } from "../../../shared/api/notify";
import { getGroup, groupSend, getCharacterAvatar } from "../../../shared/api/backend";
import { chatThemeFontSize } from "../../../shared/chatAppearance";
import type { GroupDetail } from "../../../shared/api/types";
import { dreamGroupGetState } from "../../../shared/api/dream";
import { useI18n } from "../../../shared/i18n";
import { GROUP_DREAM_ROUND_RECOVERY_DELAY_MS } from "../../../shared/dream/groupRoundRecovery";

let _idCounter = 0;
function newId() {
  return `gc-${Date.now()}-${++_idCounter}`;
}

// ── GroupChatPanel ────────────────────────────────────────────────────────────

export function GroupChatPanel({
  groupId,
  onBack,
  onDreamEnter,
  fontSize = 14,
}: {
  groupId: string;
  onBack: () => void;
  onDreamEnter: (group: GroupDetail, roster: Record<string, RosterEntry>) => void;
  fontSize?: number;
}) {
  const { t } = useI18n();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [roundLocked, setRoundLocked] = useState(false);
  const [roundStatus, setRoundStatus] = useState("");
  const [sending, setSending] = useState(false);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [rosterMap, setRosterMap] = useState<Record<string, RosterEntry>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [dreamBlock, setDreamBlock] = useState<"dreaming" | "cooldown" | null>(null);

  // Streaming refs — same pattern as ChatPanel
  const streamingLocalIdRef = useRef<Map<string, string[]>>(new Map());
  const streamingTextRef = useRef<Map<string, string>>(new Map());
  const streamCharIdRef = useRef<Map<string, string>>(new Map());
  // Mirror of rosterMap for the ws-subscribe effect below, which doesn't re-run when
  // rosterMap updates (its deps are [groupId, replaceStreamingBubbleWithParts]).
  const rosterMapRef = useRef<Record<string, RosterEntry>>({});
  useEffect(() => {
    rosterMapRef.current = rosterMap;
  }, [rosterMap]);
  const wsMsgIdMapRef = useRef<Map<string, string[]>>(new Map());
  const scrollRef = useRef<HTMLDivElement>(null);
  const roundTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    setDreamBlock(null);
    const poll = async () => {
      try {
        const state = await dreamGroupGetState(groupId);
        if (!disposed)
          setDreamBlock(state.blocks_chat ? (state.dream_state === "cooldown" ? "cooldown" : "dreaming") : null);
      } catch {
        /* older/not-yet-ready backend: keep reality chat available */
      }
      if (!disposed) timer = setTimeout(poll, 8_000);
    };
    void poll();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
    };
  }, [groupId]);

  // Inject streaming keyframes (same guard as ChatPanel)
  useEffect(() => {
    const id = "emerald-streaming-keyframes";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = `
      @keyframes streaming-cursor-blink { 0%,100%{opacity:.6} 50%{opacity:.15} }
    `;
    document.head.appendChild(style);
  }, []);

  // Load group detail + roster on mount
  useEffect(() => {
    let mounted = true;
    async function init() {
      // Ensure WS is connected (idempotent)
      try {
        const cfg = await getClientConfig();
        if (mounted) wsClient.connect(cfg.websocketBase);
      } catch {
        /* ignore */
      }

      try {
        const d = await getGroup(groupId);
        if (!mounted) return;
        setDetail(d);

        // Build initial roster map (no avatars yet)
        const initial: Record<string, RosterEntry> = {};
        for (const m of d.roster) initial[m.char_id] = { label: m.label, avatarDataUrl: null };
        setRosterMap(initial);

        // Convert recent transcript to ChatMsg[]
        const msgs: ChatMsg[] = [];
        for (const gm of d.recent) {
          const parts = splitReply(gm.content);
          const textParts = parts.length > 0 ? parts : [gm.content];
          if (gm.speaker_id === "owner") {
            textParts.forEach((text) =>
              msgs.push({
                id: newId(),
                role: "user",
                text,
                time: gm.timestamp * 1000,
              }),
            );
          } else {
            textParts.forEach((text) =>
              msgs.push({
                id: newId(),
                role: "assistant",
                text,
                time: gm.timestamp * 1000,
                speakerId: gm.speaker_id,
              }),
            );
          }
        }
        setMessages(msgs);

        // Load avatars async — update rosterMap per-char as they arrive
        for (const m of d.roster) {
          if (m.avatar_url) {
            getCharacterAvatar(m.char_id)
              .then((dataUrl) => {
                if (!mounted || !dataUrl) return;
                setRosterMap((prev) => ({
                  ...prev,
                  [m.char_id]: { ...prev[m.char_id], avatarDataUrl: dataUrl },
                }));
              })
              .catch(() => {});
          }
        }
      } catch (err) {
        if (mounted) {
          setMessages([
            {
              id: newId(),
              role: "system",
              text: `加载群聊失败：${String(err)}`,
              time: Date.now(),
            },
          ]);
        }
      }
    }
    void init();
    return () => {
      mounted = false;
    };
  }, [groupId]);

  // Auto-scroll when messages append
  const prevLenRef = useRef(0);
  useEffect(() => {
    if (messages.length > prevLenRef.current && scrollRef.current) {
      const s = scrollRef.current;
      if (s.scrollHeight - s.scrollTop - s.clientHeight < 180 || prevLenRef.current === 0) {
        s.scrollTop = s.scrollHeight;
      }
    }
    prevLenRef.current = messages.length;
  }, [messages.length]);

  // Replace in-flight streaming bubbles with canonical split content (spec-10 §4.1)
  const replaceStreamingBubbleWithParts = useCallback((msgId: string, content: string) => {
    const liveIds = streamingLocalIdRef.current.get(msgId) ?? [];
    if (liveIds.length === 0) return;
    streamingLocalIdRef.current.delete(msgId);
    streamingTextRef.current.delete(msgId);

    const parts = splitReply(content);
    if (parts.length === 0) {
      setMessages((prev) => prev.filter((m) => !liveIds.includes(m.id)));
      return;
    }
    const localIds = parts.map((_, i) => liveIds[i] ?? newId());
    setBoundedMapEntry(wsMsgIdMapRef.current, msgId, localIds, 200);

    setMessages((prev) => {
      const anchorIdx = prev.findIndex((m) => m.id === liveIds[0]);
      if (anchorIdx === -1) return prev;
      const base = prev[anchorIdx];
      const liveById = new Map(prev.filter((m) => liveIds.includes(m.id)).map((m) => [m.id, m] as const));
      // ...base spread preserves speakerId automatically
      const rebuilt: ChatMsg[] = parts.map((text, i) => ({
        ...(liveById.get(localIds[i]) ?? base),
        id: localIds[i],
        text,
        isStreaming: false,
        streamingDone: false,
        wsMsgId: i === 0 ? msgId : undefined,
      }));
      const withoutLive = prev.filter((m) => !liveIds.includes(m.id));
      const insertAt = prev.slice(0, anchorIdx).filter((m) => !liveIds.includes(m.id)).length;
      return [...withoutLive.slice(0, insertAt), ...rebuilt, ...withoutLive.slice(insertAt)];
    });
  }, []);

  // WS subscriptions
  useEffect(() => {
    const clearRoundTimer = () => {
      if (roundTimerRef.current !== null) {
        clearTimeout(roundTimerRef.current);
        roundTimerRef.current = null;
      }
    };

    // channel_message: only group messages have char_id; skip dream and 1v1
    const unsubMsg = wsClient.on("channel_message", ({ content, msg_id, source, domain, char_id }) => {
      if (source === "dream" || domain === "dream") return;
      if (!char_id) return; // 1v1 has no char_id → skip
      if (wsMsgIdMapRef.current.has(msg_id)) return; // dedup

      if (streamingLocalIdRef.current.has(msg_id)) {
        replaceStreamingBubbleWithParts(msg_id, content);
        return;
      }
      // Non-streaming path: append assistant bubbles with speakerId
      const parts = splitReply(content);
      if (parts.length === 0) return;
      const ids = parts.map(() => newId());
      setBoundedMapEntry(wsMsgIdMapRef.current, msg_id, ids, 200);
      setMessages((prev) => [
        ...prev,
        ...parts.map((text, i) => ({
          id: ids[i],
          role: "assistant" as const,
          text,
          time: Date.now(),
          wsMsgId: i === 0 ? msg_id : undefined,
          speakerId: char_id,
        })),
      ]);
      void notifyOnMessage(msg_id, rosterMapRef.current[char_id]?.label ?? char_id, content);
    });

    // stream_start{char_id} → create streaming bubble with speakerId
    const unsubStreamStart = wsClient.on("message_stream_start", ({ msg_id, domain, char_id }) => {
      if (domain === "dream") return;
      if (!char_id) return;
      const firstId = newId();
      streamingLocalIdRef.current.set(msg_id, [firstId]);
      streamingTextRef.current.set(msg_id, "");
      streamCharIdRef.current.set(msg_id, char_id);
      setMessages((prev) => [
        ...prev,
        {
          id: firstId,
          role: "assistant" as const,
          text: "",
          time: Date.now(),
          wsMsgId: msg_id,
          speakerId: char_id,
          isStreaming: true,
          streamingDone: false,
        },
      ]);
    });

    // stream_delta: accumulate text, split by \n+, update live bubbles
    const unsubStreamDelta = wsClient.on("message_stream_delta", ({ msg_id, delta }) => {
      const ids = streamingLocalIdRef.current.get(msg_id);
      if (!ids) return;
      const acc = (streamingTextRef.current.get(msg_id) ?? "") + delta;
      streamingTextRef.current.set(msg_id, acc);
      const parts = splitReply(acc);
      const effParts = parts.length === 0 ? [""] : parts;
      while (ids.length < effParts.length) ids.push(newId());
      streamingLocalIdRef.current.set(msg_id, ids);
      const lastIdx = effParts.length - 1;
      setMessages((prev) => {
        const present = new Set(prev.map((x) => x.id));
        let next = prev.map((item) => {
          const i = ids.indexOf(item.id);
          if (i === -1 || i >= effParts.length) return item;
          return {
            ...item,
            text: effParts[i],
            isStreaming: true,
            streamingDone: i !== lastIdx,
          };
        });
        const missing = ids.slice(0, effParts.length).filter((id) => !present.has(id));
        if (missing.length) {
          const base = prev.find((m) => m.id === ids[0]);
          const lastPresent = [...ids.slice(0, effParts.length)].reverse().find((id) => present.has(id));
          const insertAt = lastPresent ? next.findIndex((x) => x.id === lastPresent) + 1 : next.length;
          const added: ChatMsg[] = missing.map((id) => {
            const i = ids.indexOf(id);
            return {
              id,
              role: "assistant" as const,
              text: effParts[i],
              time: Date.now(),
              speakerId: base?.speakerId,
              isStreaming: true,
              streamingDone: i !== lastIdx,
            };
          });
          next = [...next.slice(0, insertAt), ...added, ...next.slice(insertAt)];
        }
        return next;
      });
    });

    // stream_end: close cursors; canonical channel_message will replace bubbles
    const unsubStreamEnd = wsClient.on("message_stream_end", ({ msg_id }) => {
      const ids = streamingLocalIdRef.current.get(msg_id);
      if (!ids) return;
      setMessages((prev) => prev.map((m) => (ids.includes(m.id) ? { ...m, streamingDone: true } : m)));
      const charId = streamCharIdRef.current.get(msg_id);
      streamCharIdRef.current.delete(msg_id);
      const title = (charId && rosterMapRef.current[charId]?.label) || charId || "TA";
      void notifyOnMessage(msg_id, title, streamingTextRef.current.get(msg_id) ?? "");
    });

    // Reality rounds do not expose a state endpoint. Keep the same whole-round
    // timeout contract as group Dream, then unlock visibly if its WS end was lost.
    const unsubRoundStart = wsClient.on("group_round_start", ({ group_id, domain }) => {
      if (group_id !== groupId || domain === "dream") return;
      clearRoundTimer();
      setRoundLocked(true);
      setRoundStatus(t("groupDream.status.membersResponding"));
      roundTimerRef.current = setTimeout(() => {
        setRoundLocked(false);
        setRoundStatus("");
        setMessages((prev) => [
          ...prev,
          {
            id: newId(),
            role: "system",
            text: t("groupDream.error.realityTimedOut"),
            time: Date.now(),
          },
        ]);
      }, GROUP_DREAM_ROUND_RECOVERY_DELAY_MS);
    });

    // group_round_end → unlock input
    const unsubRoundEnd = wsClient.on("group_round_end", ({ group_id, domain }) => {
      if (group_id !== groupId || domain === "dream") return;
      clearRoundTimer();
      setRoundLocked(false);
      setRoundStatus("");
    });

    return () => {
      unsubMsg();
      unsubStreamStart();
      unsubStreamDelta();
      unsubStreamEnd();
      unsubRoundStart();
      unsubRoundEnd();
      clearRoundTimer();
    };
  }, [groupId, replaceStreamingBubbleWithParts, t]);

  // Send message
  const send = async () => {
    const message = input.trim();
    if (!message || sending || roundLocked || dreamBlock) return;
    setInput("");
    setMessages((prev) => [...prev, { id: newId(), role: "user", text: message, time: Date.now() }]);
    setSending(true);
    try {
      await groupSend(groupId, message);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: newId(),
          role: "system",
          text: t("groupDream.error.realitySendFailed"),
          time: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSettingsSaved = useCallback(async () => {
    setShowSettings(false);
    try {
      const d = await getGroup(groupId);
      setDetail(d);
      const newMap: Record<string, RosterEntry> = {};
      for (const m of d.roster) newMap[m.char_id] = { label: m.label, avatarDataUrl: null };
      setRosterMap(newMap);
      for (const m of d.roster) {
        if (m.avatar_url) {
          getCharacterAvatar(m.char_id)
            .then((dataUrl) => {
              if (dataUrl)
                setRosterMap((prev) => ({
                  ...prev,
                  [m.char_id]: { ...prev[m.char_id], avatarDataUrl: dataUrl },
                }));
            })
            .catch(() => {});
        }
      }
    } catch {
      /* ignore — detail stays as-is */
    }
  }, [groupId]);

  // Compute which assistant bubbles show speaker label (only on speaker change)
  const showLabelSet = new Set<string>();
  {
    let prevSpeakerId: string | undefined = "__sentinel__";
    for (const m of messages) {
      if (m.role === "system") continue;
      if (m.role === "user") {
        prevSpeakerId = "__sentinel__";
        continue;
      }
      if (m.speakerId !== prevSpeakerId) {
        showLabelSet.add(m.id);
        prevSpeakerId = m.speakerId;
      }
    }
  }

  const title = detail?.title ?? groupId;
  const rosterLine = detail
    ? detail.roster.map((r) => r.label).join(" · ") +
      ` · N${detail.settings.min_responders}/M${detail.settings.max_responders}`
    : "";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        background: "var(--paper)",
        position: "relative",
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: "10px 16px",
          borderBottom: "1px solid var(--paper-edge)",
          display: "flex",
          alignItems: "center",
          gap: 10,
          background: "var(--paper-2)",
          flexShrink: 0,
        }}
      >
        <WorkspaceBackButton onClick={onBack} label={t("navigation.backGroups")} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            className="serif"
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: "var(--ink)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {title}
          </div>
          {rosterLine && (
            <div
              className="mono"
              style={{
                fontSize: chatThemeFontSize(9),
                color: "var(--ink-3)",
                letterSpacing: 1.1,
                marginTop: 1,
              }}
            >
              {rosterLine}
            </div>
          )}
        </div>
        {/* Roster avatars preview */}
        {detail && (
          <div style={{ display: "flex", gap: -4 }}>
            {detail.roster.slice(0, 5).map((m) => (
              <div key={m.char_id} style={{ marginLeft: -6 }}>
                <CharAvatar entry={rosterMap[m.char_id]} size={24} />
              </div>
            ))}
          </div>
        )}
        {detail && (
          <button
            type="button"
            onClick={() => onDreamEnter(detail, rosterMap)}
            title={t("groupDream.enter")}
            aria-label={t("groupDream.enter")}
            style={{
              border: "1px solid var(--paper-edge)",
              borderRadius: 999,
              cursor: "pointer",
              background: "var(--paper)",
              color: "var(--ink-2)",
              padding: "5px 10px",
              fontFamily: "var(--font-serif)",
              fontSize: 12,
            }}
          >
            {t("groupDream.enter")}
          </button>
        )}
        {/* Settings gear */}
        {detail && (
          <button
            onClick={() => setShowSettings(true)}
            title="群设置"
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: "var(--ink-3)",
              fontSize: 16,
              padding: "0 4px",
              lineHeight: 1,
              display: "flex",
              alignItems: "center",
            }}
          >
            ⚙
          </button>
        )}
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "12px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 1,
        }}
      >
        {messages.length === 0 && !detail && (
          <div
            className="mono"
            style={{
              textAlign: "center",
              color: "var(--ink-4)",
              marginTop: 40,
              fontSize: 11,
              letterSpacing: 1.2,
            }}
          >
            正在加载…
          </div>
        )}
        {messages.length === 0 && detail && (
          <div
            className="serif"
            style={{
              textAlign: "center",
              color: "var(--ink-3)",
              marginTop: 40,
              fontSize: 13,
              fontStyle: "italic",
            }}
          >
            发送消息，开始群聊
          </div>
        )}
        {messages.map((msg) => (
          <GroupBubble
            key={msg.id}
            msg={msg}
            showLabel={showLabelSet.has(msg.id) && msg.role === "assistant"}
            rosterEntry={msg.speakerId ? rosterMap[msg.speakerId] : undefined}
            fontSize={fontSize}
          />
        ))}
      </div>

      {/* Round status banner */}
      {roundLocked && roundStatus && (
        <div
          style={{
            padding: "5px 16px",
            background: "var(--paper-3)",
            borderTop: "1px solid var(--paper-edge)",
            textAlign: "center",
            flexShrink: 0,
          }}
        >
          <span
            className="mono"
            style={{
              fontSize: chatThemeFontSize(10),
              color: "var(--ink-3)",
              letterSpacing: 1.2,
            }}
          >
            {roundStatus}
          </span>
        </div>
      )}
      {dreamBlock && (
        <div
          style={{
            padding: "6px 16px",
            background: "var(--paper-3)",
            borderTop: "1px solid var(--paper-edge)",
            textAlign: "center",
          }}
        >
          <span
            className="mono"
            style={{
              fontSize: chatThemeFontSize(10),
              color: "var(--ink-3)",
              letterSpacing: 1,
            }}
          >
            {dreamBlock === "cooldown"
              ? t("groupDream.realityLocked.cooldown")
              : t("groupDream.realityLocked.dreaming")}
          </span>
        </div>
      )}

      {/* Input */}
      <div
        style={{
          borderTop: "1px solid var(--paper-edge)",
          padding: "10px 14px",
          display: "flex",
          gap: 8,
          background: "var(--paper-2)",
          flexShrink: 0,
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          disabled={roundLocked || sending || dreamBlock !== null}
          placeholder={
            dreamBlock
              ? dreamBlock === "cooldown"
                ? t("groupDream.realityLocked.cooldown")
                : t("groupDream.realityLocked.dreaming")
              : roundLocked
                ? roundStatus || "回应中…"
                : "发送消息…"
          }
          style={{
            flex: 1,
            padding: "8px 12px",
            background: "var(--paper)",
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-md)",
            color: "var(--ink)",
            fontFamily: "inherit",
            fontSize,
            outline: "none",
            transition: "opacity 0.15s",
            opacity: roundLocked || dreamBlock ? 0.55 : 1,
          }}
        />
        <button
          onClick={() => void send()}
          disabled={roundLocked || sending || dreamBlock !== null || !input.trim()}
          style={{
            padding: "8px 18px",
            borderRadius: "var(--radius-md)",
            background: "var(--ink)",
            color: "var(--paper)",
            border: "none",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: 13,
            fontWeight: 500,
            opacity: roundLocked || sending || dreamBlock || !input.trim() ? 0.45 : 1,
            transition: "opacity 0.15s",
          }}
        >
          {sending ? "…" : "发送"}
        </button>
      </div>

      {/* Group settings overlay */}
      {showSettings && detail && (
        <GroupSettingsPanel
          groupId={groupId}
          detail={detail}
          onClose={() => setShowSettings(false)}
          onSaved={() => void handleSettingsSaved()}
        />
      )}
    </div>
  );
}
