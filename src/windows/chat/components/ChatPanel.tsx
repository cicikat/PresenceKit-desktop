import { appStyle } from '../../../shared/appStyle';
import { memo } from 'react';
import { ChatInputState } from '../chatInputState';
import { ChatPanelView } from './ChatPanelView';
import { useChatDraftState } from '../hooks/useChatDraftState';
import { useChatVoice } from '../hooks/useChatVoice';
import { useChatReplyRecovery } from '../hooks/useChatReplyRecovery';
import { useChatDeliveryAcceptance } from '../hooks/useChatDeliveryAcceptance';
import { useChatSending } from '../hooks/useChatSending';
/* ============================================================
 * ChatPanel — 聊天窗口
 * Phase 2c+: 按日文件懒加载历史，滚顶继续往前拉
 * ============================================================ */

import { useChatHistorySync } from '../hooks/useChatHistorySync';
import { useChatStreamAndWs } from '../hooks/useChatStreamAndWs';

import { pruneStalePendingSegments, MAX_PARKED_REALITY_MESSAGES, MAX_WS_MSG_ID_MAPPINGS, type ChatMsg, type FallbackRecord, type HistoryStatus, type ParkedRealityMessage, type PendingRealitySegments, type RealityChannelMessage } from '../chatPanelUtils';

import { visibleConversationMessages } from '../../../shared/api/conversation';

import { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';

import { avatarStore } from '../../../shared/avatars/store';

import { useReasoningVisible } from '../../../shared/reasoningDisplay';
import { useToolActivityVisible } from '../../../shared/toolActivityDisplay';
import { mergeToolActivity } from '../../../shared/api/toolActivity';

import { reasoningAnchors } from '../reasoningNarration';

import { loadTurnReasoning } from '../../../shared/api/turnReasoning';

import { TurnReasoningCache, attachCanonicalTurn } from '../../../shared/api/turnReasoningState';

import { wsClient } from '../../../shared/api/ws';

import { getActiveCharacterInfo } from '../../../shared/activeCharacter';

import { useI18n } from '../../../shared/i18n';

import { chatSessionMetrics } from '../../../shared/design-mod/metrics';

import type { ChatArtifactPayload, StickerPayload } from '../../../shared/api/types';

import { setBoundedMapEntry } from '../correlation';

import { bindHttpReplyIdentity } from '../httpReplyIdentity';
import { ChatReplyFallbacks } from '../chatReplyFallbacks';
import { ChatRequests, type ChatRequestToken } from '../chatRequests';
import { advanceChatRecovery, isTerminalDelivery, rememberChatRequest, type ChatDelivery, type ReplyAvailability, type ReplyIdentity } from '../chatReconciliation';
import { ChatReceiptPolling } from '../chatReceiptPolling';
import { insertLiveMessage } from '../liveMessageOrdering';

// ── 历史加载状态 ─────────────────────────────────────────────────────────────

export const ChatPanel = memo(function ChatPanel({ archiveRequest = 0, hidden = false, engine, chatRectRef, headerVisible = true, chatFontSize = 14, chatOpacity = 1, showEmotionAccent = true, showEmotionLabel = true, dreamActive = false, characterAvatarDataUrl = null, mainLayout = 'stack', onOpenRoom, onOpenPrefs }: any) {
  const { language, t } = useI18n();
  const [state, setState] = useState(engine.get());
  useEffect(() => engine.subscribe(setState), [engine]);

  const [avatars, setAvatars] = useState(avatarStore.get());
  useEffect(() => avatarStore.subscribe(setAvatars), []);

  const hiddenTurns = useRef(new Set<string>());
  const deletedLocalIds = useRef(new Set<string>());
  const [messages, rawSetMessages] = useState<ChatMsg[]>([]);
  const setMessages = useCallback((update: React.SetStateAction<ChatMsg[]>) => {
    rawSetMessages(previous => visibleConversationMessages(typeof update==='function'?update(previous):update,hiddenTurns.current,deletedLocalIds.current));
  },[]);
  const [deleteTurn, setDeleteTurn] = useState<string>();
  const [stopButtonMount, setStopButtonMount] = useState<HTMLSpanElement | null>(null);
  const receiptScope = useRef<{ backend: string; journal: string; charId: string } | undefined>(undefined);
  const receiptPolling = useRef<ChatReceiptPolling | undefined>(undefined);
  const canonicalRequests = useRef(new Map<string, string>());
  const recoveryIdentities = useRef(new Map<string, ReplyIdentity>());
  const replacedRequests = useRef(new Map<string, string>());
  const streamByRequest = useRef(new Map<string, string>());
  const updateDelivery = useCallback((id: string, delivery: ChatDelivery, availability?: ReplyAvailability, identity?: ReplyIdentity, quotaExhausted = false) => {
    setMessages(previous => previous.map(item => {
      if (item.id !== id || !item.delivery) return item;
      const next = advanceChatRecovery(item, delivery, availability, identity);
      return { ...item, ...next, quotaExhausted: next.delivery === 'failed' && (quotaExhausted || item.quotaExhausted),
        retryDraft: next.delivery === 'completed' ? undefined : item.retryDraft };
    }));
    if (isTerminalDelivery(delivery)) receiptPolling.current?.finish(id);
    if (availability === 'rendered') recoveryIdentities.current.delete(id);
    const scope = receiptScope.current;
    if (scope && (availability === 'rendered' || delivery === 'failed' || delivery === 'not_executed')) {
      rememberChatRequest(localStorage, scope.journal, id, false);
      rememberChatRequest(localStorage, scope.backend, id, false); // legacy journal
    }
  }, []);
  useEffect(() => wsClient.on('tool_activity', activity => {
    if (activity.char_id !== getActiveCharacterInfo().id) return;
    if (activity.origin === 'chat' && activity.request_id && activity.status === 'running') {
      updateDelivery(activity.request_id, 'processing');
    }
    setMessages(previous => {
      const id = `tool:${activity.chain_id}`;
      const chain = previous.find(item => item.id === id);
      if (chain) return previous.map(item => item.id === id ? { ...item, toolActivities: mergeToolActivity(item.toolActivities ?? [], activity) } : item);
      return insertLiveMessage(previous, {
        id, role: 'system', text: '', time: activity.ts * 1000, requestId: activity.request_id, toolActivities: [activity],
      }, { requestId: activity.request_id, isToolChain: true });
    });
  }), [updateDelivery]);
  useEffect(() => {
    const expire = () => setMessages(previous => previous.map(message => message.toolActivities
      ? { ...message, toolActivities: message.toolActivities.map(item => item.status === 'running' && Date.now() - item.ts * 1000 > 600_000 ? { ...item, status: 'unknown' as const, locallyExpired: true as const } : item) }
      : message));
    const timer = window.setInterval(expire, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const reasoningVisible = useReasoningVisible();
  const toolActivityVisible = useToolActivityVisible();
  const reasoningStarts = useMemo(() => reasoningAnchors(messages), [messages]);
  const [reasoningCache] = useState(() => new TurnReasoningCache(loadTurnReasoning));
  const canonicalTurnsRef = useRef(new Map<string, string>());
  useEffect(() => () => { reasoningCache.clear(); canonicalTurnsRef.current.clear(); }, [reasoningCache]);
  const [input] = useState(() => new ChatInputState());
  const setInput = input.set;
  const [typing, setTyping] = useState(false);
  const [chatRequests] = useState(() => new ChatRequests());
  const requestRevision = useSyncExternalStore(chatRequests.subscribe, chatRequests.snapshot, chatRequests.snapshot);
  const loading = requestRevision >= 0 && (chatRequests.waitingForReply || chatRequests.waitingForStream);
  const [wakeLoading, setWakeLoading] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const metricsHistoryInitializedRef = useRef(false);
  const metricsMessageIdsRef = useRef(new Set<string>());

  // cc-tasks/36：右键引用回复。ctxMenu 是当前打开的气泡右键菜单（全局单例，避免多开）；
  // replyTarget 是待发送的引用态，text 为展示用原文、time 为该消息的整条时间戳（毫秒）。
  const { preparingRef, attachments, replyTarget, setReplyTarget, setDraftError, setAttachments, attachmentsRef, setPreparing, artifactNotice, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, preparing, artifactPreview, setArtifactPreview, ctxMenu, onReplyToMsg, setCtxMenu, onCopyMsg, draftError } = useChatDraftState({ t, messages });

  const { ttsAutoPlayRef, ttsEnabledRef, ttsEnabled, handleMicClick, voice } = useChatVoice({ setInput });

  // 按日懒加载状态
  const availableDatesRef = useRef<string[]>([]);
  const loadedDatesRef = useRef<string[]>([]);
  const isLoadingMoreRef = useRef(false);
  const noMoreHistoryRef = useRef(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [noMoreHistory, setNoMoreHistory] = useState(false);
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus>({ kind: 'loading' });
  const [loadMoreError, setLoadMoreError] = useState<'network' | 'unauthorized' | 'malformed' | null>(null);
  // 历史加载失败重试的退避倒计时（秒），仅在 network/malformed 重试等待期间非空；
  // unauthorized 从不进入这里（401 不自动重试，见下方 effect）。
  const [historyRetryCountdown, setHistoryRetryCountdown] = useState<number | null>(null);
  const historyRetryDelayRef = useRef(5000);
  // init() 可重入：先前端后后端起来时，靠 WS connected / 轮询重拉历史，而不是永远卡在 error。
  const historyStatusRef = useRef<HistoryStatus>({ kind: 'loading' });
  useEffect(() => { historyStatusRef.current = historyStatus; }, [historyStatus]);
  const mountedRef = useRef(false);
  const initInFlightRef = useRef(false);
  const stickToBottomRef = useRef(true);
  const historyRefreshPending = useRef(false);
  const refreshHistory = useRef<() => void>(() => {});
  const controlRereadDates = useRef(false);
  // scheduleAssistantSegments is declared later in this component; init() is declared
  // earlier so it can be reused by both the mount effect and the WS reconnect effect.
  // Route through a ref (kept in sync on every render, below) instead of a direct closure
  // reference to avoid a TDZ error in init's useCallback dependency array.
  const scheduleAssistantSegmentsRef = useRef<((fullText: string, wsMsgId?: string, preGeneratedIds?: string[], sticker?: StickerPayload, canonicalTurnId?: string, artifacts?: ChatArtifactPayload[], requestId?: string) => void) | null>(null);
  const flushPendingSegmentsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (historyStatus.kind === 'loading') return;
    const visibleEntries = messages.filter(message => message.role === 'user' || message.role === 'assistant');
    if (!metricsHistoryInitializedRef.current) {
      metricsHistoryInitializedRef.current = true;
      visibleEntries.forEach(message => metricsMessageIdsRef.current.add(message.id));
      chatSessionMetrics.markHistoryLoaded(visibleEntries.length);
      return;
    }
    for (const message of visibleEntries) {
      if (metricsMessageIdsRef.current.has(message.id)) continue;
      metricsMessageIdsRef.current.add(message.id);
      chatSessionMetrics.recordEntry();
    }
  }, [historyStatus.kind, messages]);

  useEffect(() => { chatSessionMetrics.setTyping(typing); }, [typing]);
  useEffect(() => { chatSessionMetrics.setLoading(loading || wakeLoading); }, [loading, wakeLoading]);

  const rootRef  = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [compactLayout, setCompactLayout] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const update = () => setCompactLayout(root.clientWidth < 760);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  // message_segments 关联：ws msg_id → 本地 ChatMsg id 列表
  const wsMsgIdToLocalIdsRef = useRef<Map<string, string[]>>(new Map());
  // Canonical history identity is a separate namespace, never a guessed WS msg_id.
  const historyLocalIdsByTurnRef = useRef<Map<string, string[]>>(new Map());
  const retiredLocalIdsRef = useRef(new Set<string>());
  // message_segments 先于 channel_message 到达时的暂存
  const pendingSegmentsByMsgIdRef = useRef<Map<string, PendingRealitySegments>>(new Map());

  // 流式气泡：msg_id → 本地 ChatMsg id 列表（按段落分气泡，随 \n 增量增长）
  const streamingLocalIdRef = useRef<Map<string, string[]>>(new Map());
  // 流式累计原始文本：msg_id → 已到达的 token 拼接（用于按 \n+ 实时切段）
  const streamingTextRef = useRef<Map<string, string>>(new Map());

  const settledStoppedRequests = useRef(new Set<string>());
  const rememberDeliveryReceipt = useChatDeliveryAcceptance(messages, mountedRef, hiddenTurns, settledStoppedRequests, replacedRequests);
  const retireStoppedRequest = useCallback((requestId: string) => {
    if(settledStoppedRequests.current.has(requestId) && !streamByRequest.current.has(requestId))return;
    settledStoppedRequests.current.add(requestId);
    const scope=receiptScope.current;
    if(scope)rememberChatRequest(localStorage,scope.journal,requestId,false);
    chatRequests.release(requestId);
    const msgId=streamByRequest.current.get(requestId);
    if (msgId) {
      chatRequests.streamEnd(msgId);
      for(const id of streamingLocalIdRef.current.get(msgId) ?? []) deletedLocalIds.current.add(id);
      deletedLocalIds.current.add(msgId);
      streamingLocalIdRef.current.delete(msgId);streamingTextRef.current.delete(msgId);
      streamByRequest.current.delete(requestId);
    }
    updateDelivery(requestId,'completed','unavailable');
    setMessages(previous=>previous);
  },[]);

  const bindHttpReply = useCallback((response: { msg_id?: string; turn_id?: string }) => {
    const binding = bindHttpReplyIdentity(response, canonicalTurnsRef.current,
      wsMsgIdToLocalIdsRef.current, streamingLocalIdRef.current, MAX_WS_MSG_ID_MAPPINGS,
      historyLocalIdsByTurnRef.current);
    if (binding.fromHistory && binding.msgId) {
      streamingLocalIdRef.current.delete(binding.msgId);
      streamingTextRef.current.delete(binding.msgId);
    }
    if (pendingSegmentTimersRef.current.length) {
      for (const id of binding.supersededLocalIds) retiredLocalIdsRef.current.add(id);
    }
    if (binding.canonicalTurnId && binding.localIds.length) {
      setMessages(previous => {
        const superseded = binding.fromHistory
          ? previous.filter(item => binding.supersededLocalIds.includes(item.id))
          : [];
        const filtered = previous.filter(item => !binding.supersededLocalIds.includes(item.id));
        const attached = attachCanonicalTurn(filtered, binding.localIds, binding.canonicalTurnId);
        if (!superseded.length) return attached;
        return attached.map(item => {
          const idx = binding.localIds.indexOf(item.id);
          if (idx === -1 || item.renderKey) return item;
          const donor = superseded[idx];
          return donor ? { ...item, renderKey: donor.renderKey ?? donor.id } : item;
        });
      });
    }
    return binding;
  }, []);

  // 注入流式动画 keyframes（仅执行一次）
  useEffect(() => {
    const id = 'emerald-streaming-keyframes';
    if (document.getElementById(id)) return;
    const style = appStyle();
    style.id = id;
    style.textContent = `
      @keyframes streaming-cursor-blink { 0%,100%{opacity:.6} 50%{opacity:.15} }
      @keyframes streaming-pulse { 0%,100%{opacity:.5} 50%{opacity:.25} }
      @keyframes mic-pulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:0.75;transform:scale(0.94)} }
    `;
    document.head.appendChild(style);
  }, []);

  // Reality messages stay hidden during Dream, then re-enter the normal WS render path on wake.
  const parkedRealityMessagesRef = useRef<Map<string, ParkedRealityMessage>>(new Map());
  const processRealityChannelMessageRef = useRef<((message: RealityChannelMessage) => void) | null>(null);

  const [replyFallbacks] = useState(() => new ChatReplyFallbacks<{
    reply: string; msgId?: string; canonicalTurnId?: string;
    normalizedHash: string; artifacts?: ChatArtifactPayload[];
    token?: ChatRequestToken; requestId?: string;
  }>());
  const replaceStreamRef = useRef<((msgId: string, content: string, normalizedHash: string, artifacts?: ChatArtifactPayload[]) => void) | null>(null);

  // Tracks fallbacks that already rendered (timer fired before WS arrived).
  // Allows late-arriving channel_message to replace/skip rather than double-append.
  // Entries expire after 15s; match by msg_id first, then hash only for old HTTP responses without msg_id.
  const recentFallbacksRef = useRef<FallbackRecord[]>([]);

  // Tracks normalizedHash → timestamp for assistant bubbles loaded from history (30s window).
  // Prevents WS channel_message from double-appending content already in the chat log.
  const recentHistoryHashesRef = useRef<Map<string, number>>(new Map());

  // Tracks normalizedHash → timestamp for content already rendered by WS channel_message (30s window).
  // Prevents HTTP fallback timers from double-appending when WS arrived before pendingRef was set
  // and the old/abnormal HTTP response has no msg_id.
  const recentWSContentHashesRef = useRef<Map<string, number>>(new Map());

  // HTTP send/upload/wake share one fallback adapter. Each local request keeps
  // its own slot; the owner cancels/replaces timers before render runs.
  const { queueHttpReply, reconcileHistory, checkProgress } = useChatReplyRecovery({ chatRequests, bindHttpReply, retireStoppedRequest, refreshHistory, updateDelivery, replyFallbacks, recoveryIdentities, setWakeLoading, wsMsgIdToLocalIdsRef, mountedRef, recentWSContentHashesRef, historyLocalIdsByTurnRef, streamingLocalIdRef, replaceStreamRef, recentFallbacksRef, scheduleAssistantSegmentsRef, receiptScope, canonicalRequests, streamByRequest, streamingTextRef, setMessages, receiptPolling, rememberDeliveryReceipt, canonicalTurnsRef });

  // Dream 打开期间屏蔽 channel_message
  const dreamActiveRef = useRef(dreamActive);
  useEffect(() => {
    if (dreamActiveRef.current && !dreamActive && historyStatusRef.current.kind === 'error'
        && historyStatusRef.current.category !== 'unauthorized') refreshHistory.current();
    dreamActiveRef.current = dreamActive;
  }, [dreamActive]);

  const parkPendingSegments = useCallback((msgId: string, pendingSegments: PendingRealitySegments) => {
    const pending = pendingSegmentsByMsgIdRef.current;
    pruneStalePendingSegments(pending);
    setBoundedMapEntry(pending, msgId, pendingSegments, MAX_PARKED_REALITY_MESSAGES);
  }, []);

  const parkRealityMessage = useCallback((message: RealityChannelMessage) => {
    const parked = parkedRealityMessagesRef.current;
    const pendingSegments = pendingSegmentsByMsgIdRef.current.get(message.msg_id);
    if (pendingSegments) pendingSegmentsByMsgIdRef.current.delete(message.msg_id);

    const existing = parked.get(message.msg_id);
    setBoundedMapEntry(parked, message.msg_id, {
      ...message,
      pendingSegments: existing?.pendingSegments ?? pendingSegments,
    }, MAX_PARKED_REALITY_MESSAGES);
  }, []);

  const { init, loadMore, onScroll } = useChatHistorySync({
    availableDatesRef,
    canonicalTurnsRef,
    chatRequests,
    controlRereadDates,
    historyLocalIdsByTurnRef,
    historyRefreshPending,
    historyRetryDelayRef,
    historyStatus,
    initInFlightRef,
    isLoadingMoreRef,
    loadedDatesRef,
    messages,
    mountedRef,
    noMoreHistoryRef,
    queueHttpReply,
    recentHistoryHashesRef,
    reconcileHistory,
    recoveryIdentities,
    refreshHistory,
    replyFallbacks,
    scrollRef,
    setHistoryRetryCountdown,
    setHistoryStatus,
    setIsLoadingMore,
    setLoadMoreError,
    setMessages,
    setNoMoreHistory,
    setWakeLoading,
    stickToBottomRef,
  });
  // ── 注册聊天区位置 ────────────────────────────────────────────────────────

  useEffect(() => {
    const update = () => {
      if (rootRef.current && chatRectRef) chatRectRef.current = rootRef.current.getBoundingClientRect();
    };
    update();
    window.addEventListener('resize', update);
    const h = setInterval(update, 1000);
    return () => { window.removeEventListener('resize', update); clearInterval(h); };
  }, []);

  const sendRef = useRef<(retry?: ChatMsg) => Promise<void>>(async () => {});
  const { pendingSegmentTimersRef, scheduleAssistantSegments } = useChatStreamAndWs({
    canonicalRequests,
    canonicalTurnsRef,
    chatRequests,
    dreamActive,
    dreamActiveRef,
    engine,
    flushPendingSegmentsRef,
    historyLocalIdsByTurnRef,
    historyStatusRef,
    init,
    loading,
    messages,
    parkPendingSegments,
    parkRealityMessage,
    parkedRealityMessagesRef,
    pendingSegmentsByMsgIdRef,
    processRealityChannelMessageRef,
    receiptPolling,
    receiptScope,
    recentFallbacksRef,
    recentHistoryHashesRef,
    recentWSContentHashesRef,
    recoveryIdentities,
    replaceStreamRef,
    replyFallbacks,
    retiredLocalIdsRef,
    scheduleAssistantSegmentsRef,
    scrollRef,
    send: (retry?: ChatMsg) => sendRef.current(retry),
    setMessages,
    setTyping,
    setWakeLoading,
    settledStoppedRequests,
    state,
    stickToBottomRef,
    streamByRequest,
    streamingLocalIdRef,
    streamingTextRef,
    t,
    ttsAutoPlayRef,
    ttsEnabledRef,
    typing,
    updateDelivery,
    wakeLoading,
    wsMsgIdToLocalIdsRef,
  });
  // ── 输入处理 ──────────────────────────────────────────────────────────────

  const { send, onClickAttach, onInputChange, pasteAttachments } = useChatSending({ setInput, engine, state, receiptScope, mountedRef, input, preparingRef, attachments, replacedRequests, replyTarget, chatRequests, receiptPolling, replyFallbacks, flushPendingSegmentsRef, setReplyTarget, setMessages, canonicalRequests, rememberDeliveryReceipt, bindHttpReply, recoveryIdentities, queueHttpReply, streamByRequest, updateDelivery, setDraftError, sendRef, t, setAttachments, attachmentsRef, setPreparing, setShowAttachMenu, setIsDraggingOver });

  return <ChatPanelView {...{ state, characterAvatarDataUrl, avatars, chatFontSize, compactLayout, mainLayout, hidden, rootRef, headerVisible, engine, language, onOpenPrefs, messages, historyStatus, artifactNotice, chatOpacity, chatRequests, historyRetryCountdown, init, isLoadingMore, loadMore, loadMoreError, loading, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, onScroll, preparing, reasoningCache, reasoningStarts, reasoningVisible, scrollRef, send, checkProgress, showEmotionAccent, showEmotionLabel, t, toolActivityVisible, ttsEnabled, typing, wakeLoading, artifactPreview, setArtifactPreview, ctxMenu, onReplyToMsg, setDeleteTurn, setCtxMenu, onCopyMsg, archiveRequest, attachments, controlRereadDates, deleteTurn, deletedLocalIds, draftError, handleMicClick, hiddenTurns, input, onClickAttach, onInputChange, onOpenRoom, pasteAttachments, rawSetMessages, refreshHistory, replyTarget, retireStoppedRequest, setAttachments, setDraftError, setReplyTarget, setShowAttachMenu, setStopButtonMount, showAttachMenu, stopButtonMount, voice, isDraggingOver }} />;
});
