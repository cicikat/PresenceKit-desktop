import type { Dispatch, SetStateAction, RefObject } from "react";

import {
  newId,
  normalizeForDedup,
  splitReply,
  MAX_WS_MSG_ID_MAPPINGS,
  type ChatMsg,
  type FallbackRecord,
} from "../chatPanelUtils";

import { useEffect, useCallback } from "react";

import { getChatRequest } from "../../../shared/api/backend";

import { normalizeChatArtifacts } from "../../../shared/api/chatArtifacts";

import { getClientConfig, onClientConfigChange } from "../../../shared/api/config";

import { wsClient } from "../../../shared/api/ws";

import { getActiveCharacterInfo } from "../../../shared/activeCharacter";

import type { ChatArtifactPayload, StickerPayload } from "../../../shared/api/types";

import { hasRegisteredMessage, pruneRenderedFallbacks, setBoundedMapEntry } from "../correlation";

import { ChatReplyFallbacks, type ReplySource } from "../chatReplyFallbacks";
import { ChatRequests, type ChatRequestToken } from "../chatRequests";
import {
  deliveryFromReceipt,
  isTerminalDelivery,
  pendingChatIds,
  recoveredReply,
  safeChatPrefix,
  type ChatDelivery,
  type ReplyAvailability,
  type ReplyIdentity,
} from "../chatReconciliation";
import { ChatReceiptPolling } from "../chatReceiptPolling";

interface Context {
  chatRequests: ChatRequests;
  bindHttpReply: (response: { msg_id?: string; turn_id?: string }) => {
    msgId?: string;
    canonicalTurnId?: string;
    localIds: readonly string[];
    supersededLocalIds: readonly string[];
    fromHistory: boolean;
  };
  retireStoppedRequest: (requestId: string) => void;
  refreshHistory: RefObject<() => void>;
  updateDelivery: (
    id: string,
    delivery: ChatDelivery,
    availability?: ReplyAvailability,
    identity?: ReplyIdentity,
    quotaExhausted?: boolean,
  ) => void;
  replyFallbacks: ChatReplyFallbacks<{
    reply: string;
    msgId?: string;
    canonicalTurnId?: string;
    normalizedHash: string;
    artifacts?: ChatArtifactPayload[];
    token?: ChatRequestToken;
  }>;
  recoveryIdentities: RefObject<Map<string, ReplyIdentity>>;
  setWakeLoading: Dispatch<SetStateAction<boolean>>;
  wsMsgIdToLocalIdsRef: RefObject<Map<string, string[]>>;
  mountedRef: RefObject<boolean>;
  recentWSContentHashesRef: RefObject<Map<string, number>>;
  historyLocalIdsByTurnRef: RefObject<Map<string, string[]>>;
  streamingLocalIdRef: RefObject<Map<string, string[]>>;
  replaceStreamRef: RefObject<
    ((msgId: string, content: string, normalizedHash: string, artifacts?: ChatArtifactPayload[]) => void) | null
  >;
  recentFallbacksRef: RefObject<FallbackRecord[]>;
  scheduleAssistantSegmentsRef: RefObject<
    | ((
        fullText: string,
        wsMsgId?: string,
        preGeneratedIds?: string[],
        sticker?: StickerPayload,
        canonicalTurnId?: string,
        artifacts?: ChatArtifactPayload[],
      ) => void)
    | null
  >;
  receiptScope: RefObject<{ backend: string; journal: string; charId: string } | undefined>;
  canonicalRequests: RefObject<Map<string, string>>;
  streamByRequest: RefObject<Map<string, string>>;
  streamingTextRef: RefObject<Map<string, string>>;
  setMessages: (update: React.SetStateAction<ChatMsg[]>) => void;
  receiptPolling: RefObject<ChatReceiptPolling | undefined>;
  canonicalTurnsRef: RefObject<Map<string, string>>;
}

export function useChatReplyRecovery({
  chatRequests,
  bindHttpReply,
  retireStoppedRequest,
  refreshHistory,
  updateDelivery,
  replyFallbacks,
  recoveryIdentities,
  setWakeLoading,
  wsMsgIdToLocalIdsRef,
  mountedRef,
  recentWSContentHashesRef,
  historyLocalIdsByTurnRef,
  streamingLocalIdRef,
  replaceStreamRef,
  recentFallbacksRef,
  scheduleAssistantSegmentsRef,
  receiptScope,
  canonicalRequests,
  streamByRequest,
  streamingTextRef,
  setMessages,
  receiptPolling,
  canonicalTurnsRef,
}: Context) {
  const queueHttpReply = useCallback(
    (
      response: {
        state?: string;
        reply: string;
        msg_id?: string;
        turn_id?: string;
        request_id?: string;
        artifacts?: ChatArtifactPayload[];
      },
      source: ReplySource,
      token?: ChatRequestToken,
    ) => {
      if (token) {
        if (!chatRequests.isCurrent(token)) return;
      }
      const { msgId, canonicalTurnId, fromHistory } = bindHttpReply(response);
      const requestId = token?.id ?? response.request_id;
      if (response.state === "stopped" || response.state === "interrupted") {
        if (requestId) retireStoppedRequest(requestId);
        refreshHistory.current();
        return;
      }
      const markRendered = () => {
        if (requestId) updateDelivery(requestId, "completed", "rendered", response);
      };
      if (token) {
        chatRequests.bind(token, msgId);
        if (chatRequests.size > 1) replyFallbacks.disableLegacySendMatching();
      }
      const artifacts = normalizeChatArtifacts(response.artifacts);
      if (requestId) {
        setBoundedMapEntry(
          recoveryIdentities.current,
          requestId,
          { msg_id: response.msg_id, turn_id: response.turn_id },
          MAX_WS_MSG_ID_MAPPINGS,
        );
        updateDelivery(requestId, "completed", "recoverable", response);
      }
      if (!String(response.reply ?? "").trim() && !artifacts?.length) {
        if (requestId) {
          updateDelivery(requestId, "completed", fromHistory ? "rendered" : "unavailable", response);
          if (!fromHistory) refreshHistory.current();
        }
        if (msgId) chatRequests.streamEnd(msgId);
        if (source === "wake") setWakeLoading(false);
        else if (token) chatRequests.settle(token);
        return;
      }
      const normalizedHash = normalizeForDedup(response.reply);
      const allowLegacyHash = !requestId && (token ? chatRequests.allowsLegacyHash(token) : true);
      if (fromHistory || (msgId && hasRegisteredMessage(wsMsgIdToLocalIdsRef.current, msgId))) {
        markRendered();
        if (source === "wake") setWakeLoading(false);
        else if (token) chatRequests.settle(token);
        return;
      }
      replyFallbacks.defer(
        source,
        { msgId, normalizedHash, allowLegacyHash },
        {
          reply: response.reply,
          msgId,
          canonicalTurnId,
          normalizedHash,
          artifacts,
          token,
        },
        source === "wake" ? 5000 : 3000,
        (pending, sourceKind) => {
          if (!mountedRef.current) return;
          const { reply, msgId, canonicalTurnId, normalizedHash, artifacts, token } = pending;
          const clearWaiting = () => {
            if (sourceKind === "wake") setWakeLoading(false);
            else if (token) chatRequests.settle(token);
          };
          const wsRenderedAt = recentWSContentHashesRef.current.get(normalizedHash);
          const alreadyRendered =
            (canonicalTurnId && historyLocalIdsByTurnRef.current.has(canonicalTurnId)) ||
            (msgId
              ? hasRegisteredMessage(wsMsgIdToLocalIdsRef.current, msgId)
              : allowLegacyHash && wsRenderedAt !== undefined && Date.now() - wsRenderedAt < 30_000);
          if (alreadyRendered) {
            markRendered();
            clearWaiting();
            return;
          }
          if (msgId && streamingLocalIdRef.current.has(msgId)) {
            replaceStreamRef.current?.(msgId, reply, normalizedHash, artifacts);
            markRendered();
            clearWaiting();
            return;
          }
          const parts = splitReply(reply);
          const fallbackIds = (parts.length ? parts : artifacts?.length ? [""] : []).map(() => newId());
          const now = Date.now();
          recentFallbacksRef.current = [
            ...pruneRenderedFallbacks(recentFallbacksRef.current, now),
            {
              sourceKind,
              msgId,
              normalizedHash,
              renderedAt: now,
              renderedMsgIds: fallbackIds,
            },
          ];
          if (msgId) setBoundedMapEntry(wsMsgIdToLocalIdsRef.current, msgId, fallbackIds, MAX_WS_MSG_ID_MAPPINGS);
          clearWaiting();
          scheduleAssistantSegmentsRef.current?.(reply, undefined, fallbackIds, undefined, canonicalTurnId, artifacts);
          markRendered();
          console.log("[chat] appendSource: fallback | loadingSource:", sourceKind, "| msg_id:", msgId ?? "(none)");
        },
        token?.id ?? response.request_id,
      );
    },
    [bindHttpReply, chatRequests, replyFallbacks, updateDelivery],
  );

  const reconcileChat = useCallback(
    async (id: string, current: () => boolean) => {
      const scope = receiptScope.current;
      const isCurrent = () =>
        current() &&
        mountedRef.current &&
        receiptScope.current === scope &&
        getActiveCharacterInfo().id === scope?.charId;
      if (!scope || !isCurrent() || canonicalRequests.current.has(id)) return true;
      try {
        const receipt = await getChatRequest(id, scope.journal);
        if (!isCurrent()) return true;
        if (!receipt) return false; // another WebView is reading this receipt
        const delivery = deliveryFromReceipt(id, receipt);
        if (receipt.status === "stopped" || receipt.status === "deleted") {
          retireStoppedRequest(id);
          refreshHistory.current();
        }
        let recoveringBody = false;
        if (delivery === "completed") {
          const { identity, result } = recoveredReply(id, receipt);
          const claimedByOther =
            identity.msg_id &&
            [...canonicalRequests.current].some(([request, msgId]) => request !== id && msgId === identity.msg_id);
          if (claimedByOther) {
            updateDelivery(id, "completed", "unavailable");
            chatRequests.release(id);
            return true;
          }
          recoveringBody = Boolean(result && (result.reply.trim() || normalizeChatArtifacts(result.artifacts)?.length));
          const { msgId, fromHistory } = bindHttpReply(identity);
          setBoundedMapEntry(recoveryIdentities.current, id, identity, MAX_WS_MSG_ID_MAPPINGS);
          const rendered = fromHistory || Boolean(msgId && hasRegisteredMessage(wsMsgIdToLocalIdsRef.current, msgId));
          updateDelivery(
            id,
            "completed",
            rendered ? "rendered" : recoveringBody ? "recoverable" : "unavailable",
            identity,
          );
          if (result && recoveringBody && !rendered) queueHttpReply(result, "send");
          else if (!rendered) refreshHistory.current();
        } else {
          updateDelivery(id, delivery, undefined, undefined, receipt.error_code === "upstream_quota_exhausted");
        }
        if (isTerminalDelivery(delivery)) {
          chatRequests.release(id);
          const msgId = streamByRequest.current.get(id);
          streamByRequest.current.delete(id);
          if (msgId && !recoveringBody) {
            chatRequests.streamEnd(msgId);
            const bubbleIds = streamingLocalIdRef.current.get(msgId) ?? [];
            // Keep visible stream identity so a late canonical reply replaces
            // the preserved prose instead of appending a duplicate.
            if (!safeChatPrefix(streamingTextRef.current.get(msgId) ?? "").trim()) {
              streamingLocalIdRef.current.delete(msgId);
              streamingTextRef.current.delete(msgId);
            }
            setMessages((previous) =>
              previous
                .filter((item) => !bubbleIds.includes(item.id) || Boolean(item.text.trim()))
                .map((item) =>
                  bubbleIds.includes(item.id) ? { ...item, isStreaming: false, streamingDone: true } : item,
                ),
            );
          }
        }
        return isTerminalDelivery(delivery);
      } catch {
        // The original POST remains unresolved after a failed read.
        if (isCurrent()) updateDelivery(id, "unknown");
        return false;
      }
    },
    [bindHttpReply, chatRequests, queueHttpReply, updateDelivery],
  );

  useEffect(() => {
    let active = true;
    const polling = new ChatReceiptPolling(reconcileChat, (id) => updateDelivery(id, "unknown"));
    receiptPolling.current = polling;
    const recover = async () => {
      const { backendBase } = await getClientConfig();
      if (!active) return;
      const charId = getActiveCharacterInfo().id;
      if (receiptScope.current && receiptScope.current.charId !== charId) return;
      const journal = JSON.stringify([backendBase, charId]);
      receiptScope.current ??= { backend: backendBase, journal, charId };
      const ids = [
        ...new Set([...pendingChatIds(localStorage, backendBase), ...pendingChatIds(localStorage, journal)]),
      ].filter((id) => !canonicalRequests.current.has(id));
      for (const id of ids) if (!chatRequests.has(id)) polling.observe(id);
    };
    const cancel = () => {
      active = false;
      receiptScope.current = undefined;
      polling.clear();
    };
    void recover();
    const unsubConfig = onClientConfigChange(cancel);
    const unsubscribe = wsClient.on("state", (connection) => {
      if (connection === "connected") void recover();
    });
    return () => {
      cancel();
      unsubConfig();
      unsubscribe();
    };
  }, [chatRequests, reconcileChat, updateDelivery]);

  const reconcileHistory = useCallback(() => {
    // Binding refreshes the bounded map's insertion order; iterate a snapshot.
    for (const [msgId, turnId] of [...canonicalTurnsRef.current]) {
      if (historyLocalIdsByTurnRef.current.has(turnId)) bindHttpReply({ msg_id: msgId, turn_id: turnId });
    }
    for (const [id, identity] of recoveryIdentities.current) {
      if (identity.turn_id && historyLocalIdsByTurnRef.current.has(identity.turn_id)) {
        bindHttpReply(identity);
        updateDelivery(id, "completed", "rendered", identity);
      }
    }
  }, [bindHttpReply, updateDelivery]);

  return { queueHttpReply, reconcileHistory };
}
