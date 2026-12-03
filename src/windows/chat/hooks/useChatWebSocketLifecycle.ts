import { useEffect } from "react";
import {
  newId,
  normalizeForDedup,
  pruneStalePendingSegments,
  splitReply,
  MAX_PARKED_REALITY_MESSAGES,
  MAX_WS_MSG_ID_MAPPINGS,
  type ChatMsg,
  type FallbackRecord,
  type ParkedRealityMessage,
  type RealityChannelMessage,
} from "../chatPanelUtils";
import { MOOD_HUE, MOOD_LABEL_EN } from "../../../shared/ui/UIKit";
import { normalizeChatArtifacts } from "../../../shared/api/chatArtifacts";
import { getClientConfig } from "../../../shared/api/config";
import { wsClient } from "../../../shared/api/ws";
import { notifyOnMessage } from "../../../shared/api/notify";
import { getActiveCharacterInfo, getActiveCharacterName } from "../../../shared/activeCharacter";
import { isSingleRealityMessage, isSingleRealityStream } from "../../../shared/api/realityMessageScope";
import { findRenderedFallback, pruneRenderedFallbacks, setBoundedMapEntry } from "../correlation";
import { matchesHistoryReplay } from "../httpReplyIdentity";
import { pendingChatIds, requestForCanonicalReply, safeChatPrefix } from "../chatReconciliation";

export function useChatWebSocketLifecycle(
  ctx: any,
  scheduleAssistantSegments: (...args: any[]) => void,
  replaceStreamingBubbleWithParts: (...args: any[]) => void,
) {
  // ── WS 连接 + channel_message / message_segments 订阅 ────────────────────

  useEffect(() => {
    let mounted = true;
    getClientConfig().then((cfg) => {
      if (mounted) wsClient.connect(cfg.websocketBase);
    });

    // 先开前端后开后端：历史加载在 WS 就绪前失败后，一旦后端真的活了（WS connected）
    // 就重拉一次历史，而不是永远停在 error 空白页。
    const unsubWsState = wsClient.on("state", (connState) => {
      if (connState === "disconnected") {
        const scope = ctx.receiptScope.current;
        if (scope) {
          for (const id of pendingChatIds(localStorage, scope.journal)) {
            if (ctx.chatRequests.has(id)) ctx.receiptPolling.current?.observe(id);
          }
        }
      }
      if (
        connState === "connected" &&
        (ctx.historyStatusRef.current.kind === "error" || ctx.recoveryIdentities.current.size > 0)
      ) {
        void ctx.init(ctx.historyStatusRef.current.kind !== "error");
      }
    });

    const processRealityChannelMessage = (message: RealityChannelMessage) => {
      if (message.request_id && ctx.settledStoppedRequests.current.has(message.request_id)) return;
      if (!isSingleRealityMessage(message, getActiveCharacterInfo().id)) return;
      const { content, msg_id, source, sticker } = message;
      // Phase A: WS now carries the canonical turn_id. Bind it immediately so
      // every downstream path (stream replace, segments, dedup) sees the turn
      // without waiting for an HTTP response to fill it in.
      const wsTurnId = typeof message.turn_id === "string" && message.turn_id ? message.turn_id : undefined;
      if (wsTurnId) setBoundedMapEntry(ctx.canonicalTurnsRef.current, msg_id, wsTurnId, MAX_WS_MSG_ID_MAPPINGS);
      if (typeof content === "string" && safeChatPrefix(content) !== content) return;
      const artifacts = normalizeChatArtifacts(message.artifacts);
      if (!content.trim() && !sticker && !artifacts?.length) return;
      // Defense: only consume reality ctx.messages (source field added P0; old server = no source = reality).
      if (source && source !== "reality") return;
      pruneStalePendingSegments(ctx.pendingSegmentsByMsgIdRef.current);

      let duplicateDropped = false;
      const normalizedHash = normalizeForDedup(content || sticker?.data_url || artifacts?.[0]?.id || "");

      for (const settled of ctx.replyFallbacks.canonical(msg_id, normalizedHash, message.request_id)) {
        duplicateDropped = true;
        if (settled.source === "wake") ctx.setWakeLoading(false);
        else if (settled.payload.token) ctx.chatRequests.settle(settled.payload.token);
      }
      ctx.chatRequests.canonical(msg_id);
      const requestId = requestForCanonicalReply(msg_id, message.request_id, ctx.recoveryIdentities.current);
      if (requestId) {
        setBoundedMapEntry(ctx.canonicalRequests.current, requestId, msg_id, MAX_WS_MSG_ID_MAPPINGS);
        ctx.updateDelivery(requestId, "completed", "rendered", {
          msg_id,
          turn_id: ctx.canonicalTurnsRef.current.get(msg_id),
        });
        ctx.chatRequests.release(requestId);
        ctx.streamByRequest.current.delete(requestId);
      }

      // Check if a fallback was already rendered (timer fired before WS arrived).
      // In that case, wire the fallback bubble IDs to this msg_id and return early —
      // message_segments will then update those bubbles' segmentedContent in place.
      ctx.recentFallbacksRef.current = pruneRenderedFallbacks(ctx.recentFallbacksRef.current);
      const matchedFallback = findRenderedFallback<FallbackRecord>(
        ctx.recentFallbacksRef.current,
        msg_id,
        normalizedHash,
      );
      if (matchedFallback) {
        ctx.recentFallbacksRef.current = ctx.recentFallbacksRef.current.filter(
          (r: FallbackRecord) => r !== matchedFallback,
        );
        // Wire fallback bubble IDs to this msg_id so message_segments can update segmentedContent
        setBoundedMapEntry(
          ctx.wsMsgIdToLocalIdsRef.current,
          msg_id,
          matchedFallback.renderedMsgIds,
          MAX_WS_MSG_ID_MAPPINGS,
        );
        if (wsTurnId) {
          setBoundedMapEntry(
            ctx.historyLocalIdsByTurnRef.current,
            wsTurnId,
            [...matchedFallback.renderedMsgIds],
            MAX_WS_MSG_ID_MAPPINGS,
          );
          ctx.setMessages((prev: ChatMsg[]) =>
            prev.map((m: ChatMsg) =>
              matchedFallback.renderedMsgIds.includes(m.id) && !m.turnId ? { ...m, turnId: wsTurnId } : m,
            ),
          );
        }
        // Apply pending message_segments immediately if they already arrived before channel_message
        const pending = ctx.pendingSegmentsByMsgIdRef.current.get(msg_id);
        if (pending) {
          ctx.pendingSegmentsByMsgIdRef.current.delete(msg_id);
          const strippedParts = splitReply(pending.content);
          // Only map per-index when paragraph counts match; otherwise keep raw text.
          // `?? strippedParts[0]` on mismatch duplicated the full message into bubbles.
          const countsMatch = strippedParts.length === matchedFallback.renderedMsgIds.length;
          ctx.setMessages((prev: ChatMsg[]) =>
            prev.map((m: ChatMsg) => {
              const idx = matchedFallback.renderedMsgIds.indexOf(m.id);
              if (idx === -1) return m;
              return {
                ...m,
                segments: pending.segments,
                segmentedContent: countsMatch ? strippedParts[idx] : undefined,
              };
            }),
          );
        }
        console.log(
          "[chat] appendSource: late-ws-replace | msg_id:",
          msg_id,
          "| replacedFallback: true | sourceKind:",
          matchedFallback.sourceKind,
          "| normalizedHash:",
          normalizedHash,
          "| renderedMsgIds:",
          matchedFallback.renderedMsgIds,
          "| pendingSegmentsApplied:",
          !!pending,
          "| pendingWake: false | pendingSend: false | duplicateDropped: false",
        );
        return;
      }

      const contentHashRaw = content.length > 0 ? content.slice(0, 32).replace(/\s+/g, " ") : "(empty)";
      const partsCount = content.split(/\n+/).filter((s) => s.trim().length > 0).length;

      // History dedup: canonical turn_id/msg_id is registered during chat-log replay.
      // Content hash remains a short-lived fallback for legacy entries without turn_id.
      const _wsNow = Date.now();
      ctx.recentHistoryHashesRef.current.forEach((ts: number, h: string) => {
        if (_wsNow - ts > 30_000) ctx.recentHistoryHashesRef.current.delete(h);
      });
      if (
        matchesHistoryReplay(
          ctx.canonicalTurnsRef.current.get(msg_id),
          ctx.historyLocalIdsByTurnRef.current,
          !message.request_id && !requestId && ctx.recentHistoryHashesRef.current.has(normalizedHash),
        )
      ) {
        ctx.pendingSegmentsByMsgIdRef.current.delete(msg_id);
        console.log(
          "[chat] appendSource: history-ws-dedup | msg_id:",
          msg_id,
          "| normalizedHash:",
          normalizedHash,
          "| textPreview:",
          content.slice(0, 40),
        );
        return;
      }

      console.log(
        "[chat] appendSource: ws | msg_id:",
        msg_id,
        "| source:",
        source ?? "reality",
        "| contentHash:",
        contentHashRaw,
        "| partsCount:",
        partsCount,
        "| normalizedHash:",
        normalizedHash,
        "| duplicateDropped:",
        duplicateDropped,
        "| replacedFallback: false",
      );

      // 流式气泡替换：canonical channel_message 到达时用干净版替换临时气泡。
      // 注意：必须在 scheduleAssistantSegments 之前处理，否则 ctx.wsMsgIdToLocalIdsRef 里
      // 已存的 msg_id 会触发 duplicate-skip guard 而跳过渲染。
      if (ctx.streamingLocalIdRef.current.has(msg_id)) {
        ctx.chatRequests.streamVisible(msg_id);
        ctx.chatRequests.canonical(msg_id);
        // Reconcile the live streamed bubbles with the canonical (scrubbed)
        // split. Also maps any already-parked message_segments per-index.
        replaceStreamingBubbleWithParts(msg_id, content, normalizedHash, artifacts);
        if (wsTurnId) {
          const ids = ctx.wsMsgIdToLocalIdsRef.current.get(msg_id);
          if (ids?.length)
            setBoundedMapEntry(ctx.historyLocalIdsByTurnRef.current, wsTurnId, [...ids], MAX_WS_MSG_ID_MAPPINGS);
        }
        console.log("[chat] appendSource: stream-replace | msg_id:", msg_id, "| contentHash:", contentHashRaw);
        return;
      }

      scheduleAssistantSegments(content, msg_id, undefined, sticker, wsTurnId, artifacts);
      if (wsTurnId) {
        const ids = ctx.wsMsgIdToLocalIdsRef.current.get(msg_id);
        if (ids?.length)
          setBoundedMapEntry(ctx.historyLocalIdsByTurnRef.current, wsTurnId, [...ids], MAX_WS_MSG_ID_MAPPINGS);
      }
    };

    ctx.processRealityChannelMessageRef.current = processRealityChannelMessage;

    const unsubMsg = wsClient.on("channel_message", (message) => {
      if (!isSingleRealityMessage(message, getActiveCharacterInfo().id)) return;
      if (ctx.dreamActiveRef.current) {
        ctx.parkRealityMessage(message);
        console.log(
          "[chat] appendSource: dream-parked | msg_id:",
          message.msg_id,
          "| parkedCount:",
          ctx.parkedRealityMessagesRef.current.size,
        );
        return;
      }
      processRealityChannelMessage(message);
      void notifyOnMessage(message.msg_id, getActiveCharacterName(), message.content);
    });

    const unsubSegs = wsClient.on("message_segments", (message) => {
      if (!isSingleRealityMessage(message, getActiveCharacterInfo().id)) return;
      const { content, segments, msg_id, source } = message;
      if (
        safeChatPrefix(content) !== content ||
        segments.some((segment) => safeChatPrefix(segment.text) !== segment.text)
      )
        return;
      // Defense: only consume reality segments.
      if (source && source !== "reality") return;
      const parkedMessage = ctx.parkedRealityMessagesRef.current.get(msg_id);
      if (ctx.dreamActiveRef.current || parkedMessage) {
        if (parkedMessage) {
          ctx.parkedRealityMessagesRef.current.delete(msg_id);
          ctx.parkedRealityMessagesRef.current.set(msg_id, {
            ...parkedMessage,
            pendingSegments: { content, segments, receivedAt: Date.now() },
          });
        } else {
          ctx.parkPendingSegments(msg_id, {
            content,
            segments,
            receivedAt: Date.now(),
          });
        }
        console.log(
          "[chat] appendSource: dream-segments-parked | msg_id:",
          msg_id,
          "| parkedWithChannel:",
          !!parkedMessage,
        );
        return;
      }
      // Invariant: message_segments MUST NEVER append new assistant bubbles.
      // It only updates segmentedContent of existing bubbles via .map().
      const localIds = ctx.wsMsgIdToLocalIdsRef.current.get(msg_id);
      if (localIds && localIds.length > 0) {
        ctx.pendingSegmentsByMsgIdRef.current.delete(msg_id);
        // Bubbles already exist — update their segmentedContent in place.
        // channel_message msg_id matches: this is the expected path.
        const strippedParts = splitReply(content);
        const segContentHash = content.length > 0 ? content.slice(0, 32).replace(/\s+/g, " ") : "(empty)";
        console.log(
          "[chat] appendSource: segments-update | msg_id:",
          msg_id,
          "| localIdsCount:",
          localIds.length,
          "| contentHash:",
          segContentHash,
          "| partsCount:",
          strippedParts.length,
          "| timestamp:",
          Date.now(),
        );
        if (strippedParts.length !== localIds.length) {
          // Paragraph-count mismatch between message_segments content and the bubbles
          // created from channel_message. Per-index mapping would be wrong, and the old
          // `?? strippedParts[0]` fallback wrote the FULL segments content into bubble #0
          // (later bubbles kept their raw paragraph) — rendering duplicated text that
          // looked like a double-ctx.send. Keep raw bubble text; attach segments only.
          console.warn(
            "[chat] segments-count-mismatch | msg_id:",
            msg_id,
            "| strippedParts:",
            strippedParts.length,
            "| localIds:",
            localIds.length,
            "| skipping segmentedContent overwrite",
          );
          ctx.setMessages((prev: ChatMsg[]) =>
            prev.map((m: ChatMsg) => (localIds.includes(m.id) ? { ...m, segments } : m)),
          );
          return;
        }
        ctx.setMessages((prev: ChatMsg[]) =>
          prev.map((m: ChatMsg) => {
            const idx = localIds.indexOf(m.id);
            if (idx === -1) return m;
            return {
              ...m,
              segments,
              segmentedContent: strippedParts[idx],
            };
          }),
        );
      } else {
        // channel_message hasn't arrived yet — park segments; apply when channel_message arrives.
        // Parking MUST NOT create new bubbles; data is stored only.
        const strippedParts = splitReply(content);
        const segContentHash = content.length > 0 ? content.slice(0, 32).replace(/\s+/g, " ") : "(empty)";
        console.log(
          "[chat] appendSource: segments-parked | msg_id:",
          msg_id,
          "| contentHash:",
          segContentHash,
          "| partsCount:",
          strippedParts.length,
          "| timestamp:",
          Date.now(),
        );
        ctx.parkPendingSegments(msg_id, {
          content,
          segments,
          receivedAt: Date.now(),
        });
      }
    });

    // ── 流式事件订阅 ─────────────────────────────────────────────────────────

    const unsubStreamStart = wsClient.on("message_stream_start", (message) => {
      if (message.request_id && ctx.settledStoppedRequests.current.has(message.request_id)) return;
      if (!isSingleRealityStream(message, getActiveCharacterInfo().id)) return;
      const { msg_id } = message;
      if (ctx.dreamActiveRef.current) return;
      if (message.request_id) {
        ctx.updateDelivery(message.request_id, "processing");
        setBoundedMapEntry(ctx.streamByRequest.current, message.request_id, msg_id, MAX_WS_MSG_ID_MAPPINGS);
      }
      if (ctx.streamingLocalIdRef.current.has(msg_id) || ctx.wsMsgIdToLocalIdsRef.current.has(msg_id)) return;
      // Keep the waiting indicator until the first visible paragraph arrives.
      ctx.chatRequests.streamStart(msg_id);
      const firstId = newId();
      ctx.streamingLocalIdRef.current.set(msg_id, [firstId]);
      ctx.streamingTextRef.current.set(msg_id, "");
      const m = ctx.engine.get();
      ctx.setMessages((prev: ChatMsg[]) => [
        ...prev,
        {
          id: firstId,
          role: "assistant" as const,
          text: "",
          moodHue: MOOD_HUE[m.mood],
          moodLabel: MOOD_LABEL_EN[m.mood],
          time: Date.now(),
          wsMsgId: msg_id,
          reasoningPending: ctx.chatRequests.owns(msg_id) || ctx.chatRequests.has(),
          isStreaming: true,
          streamingDone: false,
        },
      ]);
      console.log("[chat] stream-start | msg_id:", msg_id, "| localId:", firstId);
    });

    const unsubStreamDelta = wsClient.on("message_stream_delta", ({ msg_id, delta }) => {
      const ids = ctx.streamingLocalIdRef.current.get(msg_id);
      if (!ids) return;
      // Accumulate raw text and re-derive paragraph bubbles live: as soon as a
      // \n boundary completes a paragraph, a new bubble appears mid-stream
      // (instead of one bubble that splits all at once on stream-end).
      const acc = (ctx.streamingTextRef.current.get(msg_id) ?? "") + delta;
      ctx.streamingTextRef.current.set(msg_id, acc);
      const parts = splitReply(safeChatPrefix(acc, true));
      if (parts.length > 0) ctx.chatRequests.streamVisible(msg_id);
      const effParts = parts.length === 0 ? [""] : parts;
      while (ids.length < effParts.length) ids.push(newId());
      ctx.streamingLocalIdRef.current.set(msg_id, ids);
      const lastIdx = effParts.length - 1;
      const m = ctx.engine.get();
      ctx.setMessages((prev: ChatMsg[]) => {
        const present = new Set(prev.map((x: ChatMsg) => x.id));
        // Update text + cursor flag of already-rendered live bubbles. Only the
        // last bubble keeps the blinking cursor (streamingDone=false).
        let next = prev.map((item: ChatMsg) => {
          const i = ids.indexOf(item.id);
          if (i === -1 || i >= effParts.length) return item;
          return {
            ...item,
            text: effParts[i],
            isStreaming: true,
            streamingDone: i !== lastIdx,
          };
        });
        // Append newly-needed bubbles after the last present live bubble.
        const missing = ids.slice(0, effParts.length).filter((id: string) => !present.has(id));
        if (missing.length) {
          const lastPresent = [...ids.slice(0, effParts.length)].reverse().find((id) => present.has(id));
          const insertAt = lastPresent ? next.findIndex((x) => x.id === lastPresent) + 1 : next.length;
          const added: ChatMsg[] = missing.map((id: string) => {
            const i = ids.indexOf(id);
            return {
              id,
              role: "assistant" as const,
              text: effParts[i],
              moodHue: MOOD_HUE[m.mood],
              moodLabel: MOOD_LABEL_EN[m.mood],
              time: Date.now(),
              wsMsgId: i === 0 ? msg_id : undefined,
              isStreaming: true,
              streamingDone: i !== lastIdx,
            };
          });
          next = [...next.slice(0, insertAt), ...added, ...next.slice(insertAt)];
        }
        return next;
      });
    });

    const unsubStreamEnd = wsClient.on("message_stream_end", ({ msg_id }) => {
      // 流结束：关闭所有气泡的打字光标，等待 canonical channel_message 替换
      ctx.chatRequests.streamEnd(msg_id);
      const ids = ctx.streamingLocalIdRef.current.get(msg_id);
      if (!ids) return;
      ctx.setMessages((prev: ChatMsg[]) =>
        prev.map((m: ChatMsg) => (ids.includes(m.id) ? { ...m, streamingDone: true } : m)),
      );
      void notifyOnMessage(msg_id, getActiveCharacterName(), ctx.streamingTextRef.current.get(msg_id) ?? "");
      console.log("[chat] stream-end | msg_id:", msg_id, "| bubbles:", ids.length);
    });

    return () => {
      mounted = false;
      unsubWsState();
      unsubMsg();
      unsubSegs();
      unsubStreamStart();
      unsubStreamDelta();
      unsubStreamEnd();
      if (ctx.processRealityChannelMessageRef.current === processRealityChannelMessage) {
        ctx.processRealityChannelMessageRef.current = null;
      }
    };
    // `ctx` is a per-render aggregate; its captured members here are stable refs,
    // controllers, React setters, or memoized callbacks. Depending on the wrapper
    // would tear down and re-register every WebSocket listener on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ctx.engine,
    ctx.init,
    ctx.parkPendingSegments,
    ctx.parkRealityMessage,
    scheduleAssistantSegments,
    replaceStreamingBubbleWithParts,
    ctx.updateDelivery,
  ]);

  useEffect(() => {
    if (ctx.dreamActive) return;
    const processRealityChannelMessage = ctx.processRealityChannelMessageRef.current;
    if (!processRealityChannelMessage || ctx.parkedRealityMessagesRef.current.size === 0) return;

    const parkedMessages: ParkedRealityMessage[] = Array.from(ctx.parkedRealityMessagesRef.current.values());
    ctx.parkedRealityMessagesRef.current.clear();
    parkedMessages.forEach((message) => {
      if (message.pendingSegments) {
        setBoundedMapEntry(
          ctx.pendingSegmentsByMsgIdRef.current,
          message.msg_id,
          { ...message.pendingSegments, receivedAt: Date.now() },
          MAX_PARKED_REALITY_MESSAGES,
        );
      }
      processRealityChannelMessage(message);
      // The normal render path consumes segments synchronously. Any remainder belongs
      // to a message that another dedup path intentionally skipped.
      ctx.pendingSegmentsByMsgIdRef.current.delete(message.msg_id);
    });
    console.log("[chat] appendSource: dream-flush | flushedCount:", parkedMessages.length);
  }, [ctx.dreamActive]);
}
