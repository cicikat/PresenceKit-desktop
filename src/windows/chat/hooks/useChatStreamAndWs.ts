// Segment timers, scroll pinning and the WS / streaming subscriptions// extracted from ChatPanel.tsx (Phase 2). Receives the panel scope via ctx;// see ChatPanel for the call site. Internal logic is verbatim.
import { useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { useChatWebSocketLifecycle } from "./useChatWebSocketLifecycle";
import {
  newId,
  normalizeForDedup,
  pruneStalePendingSegments,
  splitReply,
  MAX_WS_MSG_ID_MAPPINGS,
  type ChatMsg,
} from "../chatPanelUtils";
import { MOOD_HUE, MOOD_LABEL_EN } from "../../../shared/ui/UIKit";
import { publishPetSnapshot } from "../../../shared/pet/bridge";
import { ChatArtifactPayload, StickerPayload } from "../../../shared/api/types";
import { hasRegisteredMessage, setBoundedMapEntry } from "../correlation";

export function useChatStreamAndWs(ctx: any) {
  // ── 分段消息 timers ───────────────────────────────────────────────────────

  const pendingSegmentTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    return () => {
      pendingSegmentTimersRef.current.forEach(clearTimeout);
      pendingSegmentTimersRef.current = [];
      ctx.retiredLocalIdsRef.current.clear();
    };
  }, []);

  const scheduleAssistantSegments = useCallback(
    (
      fullText: string,
      wsMsgId?: string,
      preGeneratedIds?: string[],
      sticker?: StickerPayload,
      canonicalTurnId?: string,
      artifacts?: ChatArtifactPayload[],
    ) => {
      const textParts = splitReply(fullText);
      if (textParts.length === 0 && !sticker && !artifacts?.length) return;
      const parts = textParts.length > 0 ? textParts : [""];
      const dedupContent = fullText || sticker?.data_url || artifacts?.[0]?.id || "";
      const contentHashRaw = dedupContent.slice(0, 32).replace(/\s+/g, " ");
      const contentHashNormalized = normalizeForDedup(dedupContent);
      const appendSource = wsMsgId ? "ws" : "fallback";

      // Guard: if this wsMsgId was already processed (e.g. double channel_message), drop it.
      if (wsMsgId && hasRegisteredMessage(ctx.wsMsgIdToLocalIdsRef.current, wsMsgId)) {
        ctx.pendingSegmentsByMsgIdRef.current.delete(wsMsgId);
        console.warn(
          "[chat] BUG-duplicate-scheduleAssistantSegments | msg_id:",
          wsMsgId,
          "| already processed — skipping to prevent double-render",
        );
        return;
      }

      console.log(
        "[chat] scheduleAssistantSegments | appendSource:",
        appendSource,
        "| msg_id:",
        wsMsgId ?? "(none)",
        "| partsCount:",
        textParts.length,
        "| contentHash:",
        contentHashRaw,
        "| normalizedHash:",
        contentHashNormalized,
        "| pendingWake:",
        ctx.replyFallbacks.has("wake"),
        "| pendingSend:",
        ctx.replyFallbacks.has("send"),
        "| timestamp:",
        Date.now(),
      );
      publishPetSnapshot({ thinking: false });

      const m = ctx.engine.get();
      const moodHue = MOOD_HUE[m.mood];
      const moodLabel = MOOD_LABEL_EN[m.mood];

      // Check for pending stripped content from message_segments that arrived first
      pruneStalePendingSegments(ctx.pendingSegmentsByMsgIdRef.current);
      const pending = wsMsgId ? ctx.pendingSegmentsByMsgIdRef.current.get(wsMsgId) : undefined;
      const strippedParts = pending ? splitReply(pending.content) : null;

      // Pre-generate ids so we can register them in the ref before ctx.setMessages resolves.
      // Caller may supply pre-generated IDs so they can record them in ctx.recentFallbacksRef
      // before the first ctx.setMessages call fires.
      const localIds = preGeneratedIds ?? parts.map(() => newId());

      if (wsMsgId) {
        setBoundedMapEntry(ctx.wsMsgIdToLocalIdsRef.current, wsMsgId, localIds, MAX_WS_MSG_ID_MAPPINGS);
        // Register WS content hash so fallback timers can detect this was already rendered.
        ctx.recentWSContentHashesRef.current.set(contentHashNormalized, Date.now());
        if (pending) ctx.pendingSegmentsByMsgIdRef.current.delete(wsMsgId);
      }

      const pushSeg = (idx: number) => {
        if (ctx.retiredLocalIdsRef.current.has(localIds[idx])) {
          ctx.retiredLocalIdsRef.current.delete(localIds[idx]);
          return;
        }
        const text = parts[idx];
        // Per-index mapping is only valid when both sides split into the same number
        // of paragraphs. On mismatch, fall back to the raw bubble text — the old
        // `?? strippedParts[0]` fallback rendered the FULL message into one bubble,
        // which displayed as duplicated text ("double-ctx.send").
        const segmentedContent =
          strippedParts && strippedParts.length === textParts.length ? strippedParts[idx] : undefined;
        console.log(
          "[chat] pushSeg-append | appendSource:",
          appendSource,
          "| msg_id:",
          wsMsgId ?? "(none)",
          "| idx:",
          idx,
          "| id:",
          localIds[idx],
          "| partsTotal:",
          textParts.length,
          "| timestamp:",
          Date.now(),
        );
        ctx.setMessages((prev: ChatMsg[]) => [
          ...prev,
          {
            id: localIds[idx],
            role: "assistant" as const,
            text,
            moodHue,
            moodLabel,
            time: Date.now(),
            reasoningPending: idx === 0 && (wsMsgId ? ctx.chatRequests.owns(wsMsgId) : ctx.chatRequests.has()),
            wsMsgId: wsMsgId && idx === 0 ? wsMsgId : undefined,
            turnId: canonicalTurnId ?? (wsMsgId ? ctx.canonicalTurnsRef.current.get(wsMsgId) : undefined),
            segments: pending?.segments,
            segmentedContent,
            sticker: idx === 0 ? sticker : undefined,
            artifacts: idx === 0 ? artifacts : undefined,
            autoPlayTts: ctx.ttsEnabledRef.current && ctx.ttsAutoPlayRef.current.chat,
          },
        ]);
      };

      pushSeg(0);

      let cumDelay = 0;
      for (let i = 1; i < parts.length; i++) {
        cumDelay += 100 + Math.random() * 900;
        const segIdx = i;
        const timer = setTimeout(() => {
          pushSeg(segIdx);
          pendingSegmentTimersRef.current = pendingSegmentTimersRef.current.filter((t) => t !== timer);
          if (!pendingSegmentTimersRef.current.length) ctx.retiredLocalIdsRef.current.clear();
        }, cumDelay);
        pendingSegmentTimersRef.current.push(timer);
      }
    },
    [ctx.engine],
  );
  ctx.scheduleAssistantSegmentsRef.current = scheduleAssistantSegments;

  // Replace an in-flight streaming bubble with the canonical content, split into
  // one bubble per paragraph (\n+). This converges the streaming path onto the
  // same final layout as scheduleAssistantSegments / the non-streaming trigger
  // path — fixing the "multi-paragraph reply collapses into one bubble" bug.
  // The first part reuses the existing streaming bubble; the rest are inserted
  // immediately after it, preserving order. All resulting localIds are registered
  // under msgId so a (possibly already-parked) message_segments envelope can map
  // per-index.
  const replaceStreamingBubbleWithParts = useCallback(
    (msgId: string | undefined, content: string, normalizedHash: string, artifacts?: ChatArtifactPayload[]): void => {
      const liveIds = (msgId ? ctx.streamingLocalIdRef.current.get(msgId) : undefined) ?? [];
      if (liveIds.length === 0) return;

      if (msgId) {
        ctx.streamingLocalIdRef.current.delete(msgId);
        ctx.streamingTextRef.current.delete(msgId);
      }
      ctx.recentWSContentHashesRef.current.set(normalizedHash, Date.now());

      const textParts = splitReply(content);
      // Canonical empty after scrub → drop all live bubbles, unless this turn
      // still has a live sidecar (sticker/artifacts) that must remain visible.
      if (textParts.length === 0 && !artifacts?.length) {
        ctx.setMessages((prev: ChatMsg[]) => prev.filter((m: ChatMsg) => !liveIds.includes(m.id)));
        console.log("[chat] stream-replace-empty | msg_id:", msgId ?? "(none)", "| liveBubbles:", liveIds.length);
        return;
      }
      const parts = textParts.length > 0 ? textParts : [""];

      // Reuse the live bubble ids in order; the canonical split may have a
      // different paragraph count than what streamed (scrub can merge/strip),
      // so add new ids when longer and drop surplus when shorter — reused ids
      // keep their React identity (no remount flash).
      const localIds = parts.map((_, i) => liveIds[i] ?? newId());
      if (msgId) setBoundedMapEntry(ctx.wsMsgIdToLocalIdsRef.current, msgId, localIds, MAX_WS_MSG_ID_MAPPINGS);

      // message_segments may have arrived first; per-index mapping is valid only
      // when both sides split into the same number of paragraphs.
      const pending = msgId ? ctx.pendingSegmentsByMsgIdRef.current.get(msgId) : undefined;
      const strippedParts = pending ? splitReply(pending.content) : null;
      const segMatch = !!(strippedParts && strippedParts.length === parts.length);
      if (pending && msgId) ctx.pendingSegmentsByMsgIdRef.current.delete(msgId);

      ctx.setMessages((prev: ChatMsg[]) => {
        const anchorIdx = prev.findIndex((m: ChatMsg) => m.id === liveIds[0]);
        if (anchorIdx === -1) return prev;
        const base = prev[anchorIdx];
        const liveById = new Map<string, ChatMsg>(
          prev.filter((m: ChatMsg) => liveIds.includes(m.id)).map((m: ChatMsg) => [m.id, m] as const),
        );
        const rebuilt: ChatMsg[] = parts.map((text, i) => {
          const reuse = liveById.get(localIds[i]) ?? base;
          return {
            ...reuse,
            id: localIds[i],
            text,
            isStreaming: false,
            streamingDone: false,
            wsMsgId: msgId && i === 0 ? msgId : undefined,
            turnId: msgId ? ctx.canonicalTurnsRef.current.get(msgId) : undefined,
            segments: segMatch ? pending!.segments : liveById.get(localIds[i])?.segments,
            segmentedContent: segMatch ? strippedParts![i] : undefined,
            autoPlayTts: ctx.ttsEnabledRef.current && ctx.ttsAutoPlayRef.current.chat,
            artifacts: i === 0 ? artifacts : undefined,
          };
        });
        // Remove all old live bubbles, then splice the rebuilt run back in at the
        // anchor's original position (robust to non-contiguous layouts).
        const withoutLive = prev.filter((m: ChatMsg) => !liveIds.includes(m.id));
        const insertAt = prev.slice(0, anchorIdx).filter((m: ChatMsg) => !liveIds.includes(m.id)).length;
        return [...withoutLive.slice(0, insertAt), ...rebuilt, ...withoutLive.slice(insertAt)];
      });
      console.log(
        "[chat] stream-replace-split | msg_id:",
        msgId ?? "(none)",
        "| liveBubbles:",
        liveIds.length,
        "| finalParts:",
        parts.length,
        "| segMatch:",
        segMatch,
      );
    },
    [],
  );

  ctx.replaceStreamRef.current = replaceStreamingBubbleWithParts;
  useChatWebSocketLifecycle(ctx, scheduleAssistantSegments, replaceStreamingBubbleWithParts);

  useEffect(() => {
    publishPetSnapshot({ thinking: ctx.loading || ctx.wakeLoading });
  }, [ctx.loading, ctx.wakeLoading]);

  // ── 吸底滚动保持（Phase C.2）────────────────────────────────────────────
  // stickToBottom tracks whether the user was at/near the bottom *before* a
  // refresh swapped the list. A refresh may keep or even shrink the message
  // count, so the old `cur > prev` gate dropped freshly sent bubbles out of
  // view; the layout effect below re-pins to the bottom whenever the user
  // was already there, regardless of how the length changed.
  useLayoutEffect(() => {
    const s = ctx.scrollRef.current;
    if (!s || !ctx.stickToBottomRef.current) return;
    s.scrollTop = s.scrollHeight;
  }, [ctx.messages, ctx.typing]);

  // ── wantToSpeak → ctx.typing 闪现 ────────────────────────────────────────────

  useEffect(() => {
    if (ctx.state.wantToSpeak) {
      ctx.setTyping(true);
      const t = setTimeout(() => ctx.setTyping(false), 2800);
      return () => clearTimeout(t);
    }
  }, [ctx.state.wantToSpeak]);

  return { pendingSegmentTimersRef, scheduleAssistantSegments };
}
