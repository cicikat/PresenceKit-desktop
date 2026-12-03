/* ============================================================
 * ChatPanel — 聊天窗口
 * Phase 2c+: 按日文件懒加载历史，滚顶继续往前拉
 * ============================================================ */

import { BubbleContextMenu, deletableBubbleTurn } from './BubbleContextMenu';
import { Bubble } from './ChatBubble';
import { ChatMessageList } from './ChatMessageList';
import { ChatComposerBar } from './ChatComposerBar';
import { useChatHistorySync } from '../hooks/useChatHistorySync';
import { useChatStreamAndWs } from '../hooks/useChatStreamAndWs';
import { BreathingAvatar } from './ChatAvatar';
import { renderStreamingContent } from './renderStreamingContent';
import {
  classifyHistoryError, describeDreamBlockedChat, dividerMsg, entriesToMsgs, formatDateCN, iconForFilename, mainLayoutGrid,
  newId, normalizeForDedup, pruneStalePendingSegments, splitReply, todayStr, truncateForPreview,
  truncateForReplyTo, MAX_PARKED_REALITY_MESSAGES, MAX_WS_MSG_ID_MAPPINGS,
  type ChatMsg, type FallbackRecord, type HistoryStatus, type ParkedRealityMessage,
  type PendingRealitySegments, type RealityChannelMessage,
} from '../chatPanelUtils';
import { ConversationControls } from './ConversationControls';
import { visibleConversationMessages, type ConversationState } from '../../../shared/api/conversation';
import { GeneratedImage } from './GeneratedImage';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, useSyncExternalStore, memo, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { format, subDays, parseISO } from 'date-fns';
import { Tag, Icon, Btn } from './UIKit';
import { MOOD_HUE, MOOD_LABEL_EN, FOCUS_LABEL_EN } from './UIKit';
import { MOOD_TABLE } from '../../../shared/state/store';
import { avatarStore } from '../../../shared/avatars/store';
import { open, save } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { UPLOAD_ALLOWED_EXTS, sendChat, uploadDocument, previewChatAttachment, desktopWake, getChatRequest } from '../../../shared/api/backend';
import { shouldSkipDesktopWake, markDesktopWakeFired } from '../../../shared/desktopWakeGate';
import { useVoiceInput } from '../../../shared/voice/useVoiceInput';
import { getDesktopTtsEnabled, getTtsAutoPlay, type TtsAutoPlaySettings } from '../../../shared/api/runtimeSettings';
import { useReasoningVisible } from '../../../shared/reasoningDisplay';
import { useToolActivityVisible } from '../../../shared/toolActivityDisplay';
import { isToolActivity, mergeToolActivity, type ToolActivity } from '../../../shared/api/toolActivity';
import { ToolActivityChain } from './ToolActivityChain';
import { reasoningAnchors } from '../reasoningNarration';
import { TurnReasoningPanel } from './TurnReasoningPanel';
import { loadTurnReasoning } from '../../../shared/api/turnReasoning';
import { downloadChatArtifact, normalizeChatArtifacts, previewChatArtifact } from '../../../shared/api/chatArtifacts';
import { TurnReasoningCache, attachCanonicalTurn } from '../../../shared/api/turnReasoningState';
import { VoiceMessageBar } from './VoiceMessageBar';
import { loadChatLogDates, loadChatLogDay } from '../../../shared/api/backend';
import { SessionPreparationError } from '../../../shared/api/sessionScope';
import { getClientConfig, onClientConfigChange } from '../../../shared/api/config';
import { classifyHttpError } from '../../../shared/api/httpError';
import { dreamGetState } from '../../../shared/api/dream';
import { wsClient } from '../../../shared/api/ws';
import { notifyOnMessage } from '../../../shared/api/notify';
import { getActiveCharacterInfo, getActiveCharacterName } from '../../../shared/activeCharacter';
import { isSingleRealityMessage, isSingleRealityStream, type RealityMessageScope } from '../../../shared/api/realityMessageScope';
import { chatThemeFontSize, injectPreviewZoom, loadChatAppearance } from '../../../shared/chatAppearance';
import { useI18n } from '../../../shared/i18n';
import { useDesignMounts } from '../../../shared/design-mod/mounts';
import { chatSessionMetrics } from '../../../shared/design-mod/metrics';
import { publishPetSnapshot } from '../../../shared/pet/bridge';
import { TypingDots } from '../../../shared/ui/TypingDots';
import type { ChatArtifactPayload, ChatLogEntry, NarrativeSegment, StickerPayload } from '../../../shared/api/types';
import { normalizeChatDisplayText } from '../chatDisplay';
import { groupToolsIntoTurns, mergeHistoryMessages, stableHistoryId } from '../chatHistoryMerge';
import { renderInlineStyled } from '../inlineStyle';
import { AssistantMarkdown } from '../AssistantMarkdown';
import { splitReplyParagraphs } from '../replyParagraphs';
import { streamDisplayText } from '../streamDisplay';
import type { MainLayoutId } from '../../../shared/layout/contract';
import {
  findRenderedFallback,
  hasRegisteredMessage,
  prunePendingSegments,
  pruneRenderedFallbacks,
  setBoundedMapEntry,
} from '../correlation';
import { mergeAttachments, fileToDraft, attachmentKind, type DraftAttachment } from '../draftAttachments';

import { createLatestTimer } from '../chatTimer';
import { bindHttpReplyIdentity, matchesHistoryReplay } from '../httpReplyIdentity';
import { ChatReplyFallbacks, type ReplySource } from '../chatReplyFallbacks';
import { ChatRequests, type ChatRequestToken } from '../chatRequests';
import { advanceChatRecovery, canResendChat, deliveryFromReceipt, isTerminalDelivery, newChatRequestId, pendingChatIds, recoveredReply, rememberChatRequest, requestForCanonicalReply, safeChatPrefix, type ChatDelivery, type ReplyAvailability, type ReplyIdentity } from '../chatReconciliation';
import { ChatReceiptPolling } from '../chatReceiptPolling';
import { historyAssistantParts, historyReplyTo, historyVisibleText } from '../chatHistory';


// ── 历史加载状态 ─────────────────────────────────────────────────────────────

export function ChatPanel({ archiveRequest = 0, hidden = false, engine, chatRectRef, headerVisible = true, chatFontSize = 14, chatOpacity = 1, showEmotionAccent = true, showEmotionLabel = true, dreamActive = false, characterAvatarDataUrl = null, mainLayout = 'stack', onOpenRoom, onOpenPrefs }: any) {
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
      return [...previous, { id, role: 'system', text: '', time: activity.ts * 1000, toolActivities: [activity] }];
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
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [chatRequests] = useState(() => new ChatRequests());
  const requestRevision = useSyncExternalStore(chatRequests.subscribe, chatRequests.snapshot, chatRequests.snapshot);
  const loading = requestRevision >= 0 && (chatRequests.has() || chatRequests.waitingForStream);
  const [wakeLoading, setWakeLoading] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const metricsHistoryInitializedRef = useRef(false);
  const metricsMessageIdsRef = useRef(new Set<string>());

  // cc-tasks/36：右键引用回复。ctxMenu 是当前打开的气泡右键菜单（全局单例，避免多开）；
  // replyTarget 是待发送的引用态，text 为展示用原文、time 为该消息的整条时间戳（毫秒）。
  const [ctxMenu, setCtxMenu] = useState<{ msg: ChatMsg; x: number; y: number } | null>(null);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const [draftError, setDraftError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  const [replyTarget, setReplyTarget] = useState<{ text: string; time: number; messageId?: string } | null>(null);
  const [artifactPreview, setArtifactPreview] = useState<{ filename: string; html: string } | null>(null);
  const [artifactNotice, setArtifactNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtxMenu(null); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  useEffect(() => {
    if (!artifactPreview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setArtifactPreview(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [artifactPreview]);

  const onBubbleContextMenu = useCallback((msg: ChatMsg, x: number, y: number) => {
    setCtxMenu({ msg, x, y });
  }, []);

  const onReplyToMsg = useCallback((msg: ChatMsg) => {
    const text = msg.segmentedContent ?? msg.text;
    setReplyTarget({ text: msg.role === 'assistant' ? text : normalizeChatDisplayText(text), time: msg.time, messageId: msg.turnId && (msg.role === 'user' || msg.role === 'assistant') ? `${msg.turnId}:${msg.role}` : undefined });
    setCtxMenu(null);
  }, []);

  const onCopyMsg = useCallback((msg: ChatMsg) => {
    const raw = msg.segmentedContent ?? msg.text;
    const text = msg.role === 'assistant' ? raw : normalizeChatDisplayText(raw);
    navigator.clipboard?.writeText(text).catch(() => {});
    setCtxMenu(null);
  }, []);

  const onDownloadArtifact = useCallback(async (item: ChatArtifactPayload) => {
    setArtifactNotice(null);
    try {
      const destPath = await save({ defaultPath: item.filename });
      if (!destPath) return;
      await downloadChatArtifact(item.id, destPath);
    } catch {
      setArtifactNotice(t('chat.artifacts.downloadFailed'));
    }
  }, [t]);

  const onPreviewArtifact = useCallback(async (item: ChatArtifactPayload) => {
    setArtifactNotice(null);
    try {
      const html = await previewChatArtifact(item.id);
      setArtifactPreview({ filename: item.filename, html: injectPreviewZoom(html, loadChatAppearance().themeFontSize) });
    } catch {
      setArtifactNotice(t('chat.artifacts.previewFailed'));
    }
  }, [t]);

  const voice = useVoiceInput();
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [ttsAutoPlay, setTtsAutoPlay] = useState<TtsAutoPlaySettings>({ chat: false, dream: false, video_call: false, desktop_pet: false, mobile: false });
  const ttsEnabledRef = useRef(ttsEnabled);
  const ttsAutoPlayRef = useRef(ttsAutoPlay);
  useEffect(() => {
    let mounted = true;
    getDesktopTtsEnabled().then(value => {
      if (!mounted) return;
      ttsEnabledRef.current = value;
      setTtsEnabled(value);
    }).catch(() => {});
    getTtsAutoPlay().then(value => {
      if (!mounted) return;
      ttsAutoPlayRef.current = value;
      setTtsAutoPlay(value);
    }).catch(() => {});
    const sync = (event: Event) => {
      const value = Boolean((event as CustomEvent<{ enabled: boolean }>).detail?.enabled);
      ttsEnabledRef.current = value;
      setTtsEnabled(value);
    };
    const syncAutoPlay = (event: Event) => {
      const value = (event as CustomEvent<TtsAutoPlaySettings>).detail;
      ttsAutoPlayRef.current = value;
      setTtsAutoPlay(value);
    };
    window.addEventListener('desktop-tts-settings', sync);
    window.addEventListener('tts-auto-play-settings', syncAutoPlay);
    return () => {
      mounted = false;
      window.removeEventListener('desktop-tts-settings', sync);
      window.removeEventListener('tts-auto-play-settings', syncAutoPlay);
    };
  }, []);
  const handleMicClick = async () => {
    if (voice.isRecording) {
      const text = await voice.stop();
      if (text) setInput(prev => prev ? `${prev} ${text}` : text);
    } else {
      await voice.start();
    }
  };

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
  const scheduleAssistantSegmentsRef = useRef<((fullText: string, wsMsgId?: string, preGeneratedIds?: string[], sticker?: StickerPayload, canonicalTurnId?: string, artifacts?: ChatArtifactPayload[]) => void) | null>(null);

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
      setMessages(previous => attachCanonicalTurn(
        previous.filter(item => !binding.supersededLocalIds.includes(item.id)),
        binding.localIds, binding.canonicalTurnId));
    }
    return binding;
  }, []);

  // 注入流式动画 keyframes（仅执行一次）
  useEffect(() => {
    const id = 'emerald-streaming-keyframes';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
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
    token: ChatRequestToken;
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
  const queueHttpReply = useCallback((
    response: { state?: string; reply: string; msg_id?: string; turn_id?: string; request_id?: string; artifacts?: ChatArtifactPayload[] },
    source: ReplySource,
    token?: ChatRequestToken,
  ) => {
    if (token) {
      if (!chatRequests.isCurrent(token)) return;
    }
    const { msgId, canonicalTurnId, fromHistory } = bindHttpReply(response);
    const requestId = token?.id ?? response.request_id;
    if (response.state==='stopped' || response.state==='interrupted') {
      if (requestId) retireStoppedRequest(requestId);
      refreshHistory.current(); return;
    }
    const markRendered = () => {
      if (requestId) updateDelivery(requestId, 'completed', 'rendered', response);
    };
    if (token) {
      chatRequests.bind(token, msgId);
      if (chatRequests.size > 1) replyFallbacks.disableLegacySendMatching();
    }
    const artifacts = normalizeChatArtifacts(response.artifacts);
    if (requestId) {
      setBoundedMapEntry(recoveryIdentities.current, requestId, { msg_id: response.msg_id, turn_id: response.turn_id }, MAX_WS_MSG_ID_MAPPINGS);
      updateDelivery(requestId, 'completed', 'recoverable', response);
    }
    if (!String(response.reply ?? '').trim() && !artifacts?.length) {
      if (requestId) {
        updateDelivery(requestId, 'completed', fromHistory ? 'rendered' : 'unavailable', response);
        if (!fromHistory) refreshHistory.current();
      }
      if (msgId) chatRequests.streamEnd(msgId);
      if (source === 'wake') setWakeLoading(false);
      else if (token) chatRequests.settle(token);
      return;
    }
    const normalizedHash = normalizeForDedup(response.reply);
    const allowLegacyHash = !requestId && (token ? chatRequests.allowsLegacyHash(token) : true);
    if (fromHistory || (msgId && hasRegisteredMessage(wsMsgIdToLocalIdsRef.current, msgId))) {
      markRendered();
      if (source === 'wake') setWakeLoading(false);
      else if (token) chatRequests.settle(token);
      return;
    }
    replyFallbacks.defer(source, { msgId, normalizedHash, allowLegacyHash }, {
      reply: response.reply, msgId, canonicalTurnId, normalizedHash, artifacts, token,
    }, source === 'wake' ? 5000 : 3000, (pending, sourceKind) => {
      if (!mountedRef.current) return;
      const { reply, msgId, canonicalTurnId, normalizedHash, artifacts, token } = pending;
      const clearWaiting = () => {
        if (sourceKind === 'wake') setWakeLoading(false);
        else if (token) chatRequests.settle(token);
      };
      const wsRenderedAt = recentWSContentHashesRef.current.get(normalizedHash);
      const alreadyRendered = (canonicalTurnId && historyLocalIdsByTurnRef.current.has(canonicalTurnId)) || (msgId
        ? hasRegisteredMessage(wsMsgIdToLocalIdsRef.current, msgId)
        : allowLegacyHash && wsRenderedAt !== undefined && Date.now() - wsRenderedAt < 30_000);
      if (alreadyRendered) { markRendered(); clearWaiting(); return; }
      if (msgId && streamingLocalIdRef.current.has(msgId)) {
        replaceStreamRef.current?.(msgId, reply, normalizedHash, artifacts);
        markRendered();
        clearWaiting();
        return;
      }
      const parts = splitReply(reply);
      const fallbackIds = (parts.length ? parts : artifacts?.length ? [''] : []).map(() => newId());
      const now = Date.now();
      recentFallbacksRef.current = [
        ...pruneRenderedFallbacks(recentFallbacksRef.current, now),
        { sourceKind, msgId, normalizedHash, renderedAt: now, renderedMsgIds: fallbackIds },
      ];
      if (msgId) setBoundedMapEntry(wsMsgIdToLocalIdsRef.current, msgId, fallbackIds, MAX_WS_MSG_ID_MAPPINGS);
      clearWaiting();
      scheduleAssistantSegmentsRef.current?.(reply, undefined, fallbackIds, undefined, canonicalTurnId, artifacts);
      markRendered();
      console.log('[chat] appendSource: fallback | loadingSource:', sourceKind, '| msg_id:', msgId ?? '(none)');
    }, token?.id ?? response.request_id);
  }, [bindHttpReply, chatRequests, replyFallbacks, updateDelivery]);

  const reconcileChat = useCallback(async (id: string, current: () => boolean) => {
    const scope = receiptScope.current;
    const isCurrent = () => current() && mountedRef.current && receiptScope.current === scope
      && getActiveCharacterInfo().id === scope?.charId;
    if (!scope || !isCurrent() || canonicalRequests.current.has(id)) return true;
    try {
      const receipt = await getChatRequest(id, scope.journal);
      if (!isCurrent()) return true;
      if (!receipt) return false; // another WebView is reading this receipt
      const delivery = deliveryFromReceipt(id, receipt);
      if (receipt.status==='stopped' || receipt.status==='deleted') {retireStoppedRequest(id);refreshHistory.current();}
      let recoveringBody = false;
      if (delivery === 'completed') {
        const { identity, result } = recoveredReply(id, receipt);
        const claimedByOther = identity.msg_id && [...canonicalRequests.current].some(
          ([request, msgId]) => request !== id && msgId === identity.msg_id);
        if (claimedByOther) {
          updateDelivery(id, 'completed', 'unavailable');
          chatRequests.release(id);
          return true;
        }
        recoveringBody = Boolean(result && (result.reply.trim() || normalizeChatArtifacts(result.artifacts)?.length));
        const { msgId, fromHistory } = bindHttpReply(identity);
        setBoundedMapEntry(recoveryIdentities.current, id, identity, MAX_WS_MSG_ID_MAPPINGS);
        const rendered = fromHistory || Boolean(msgId && hasRegisteredMessage(wsMsgIdToLocalIdsRef.current, msgId));
        updateDelivery(id, 'completed', rendered ? 'rendered' : recoveringBody ? 'recoverable' : 'unavailable', identity);
        if (result && recoveringBody && !rendered) queueHttpReply(result, 'send');
        else if (!rendered) refreshHistory.current();
      } else {
        updateDelivery(id, delivery, undefined, undefined, receipt.error_code === 'upstream_quota_exhausted');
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
          if (!safeChatPrefix(streamingTextRef.current.get(msgId) ?? '').trim()) {
            streamingLocalIdRef.current.delete(msgId);
            streamingTextRef.current.delete(msgId);
          }
          setMessages(previous => previous
            .filter(item => !bubbleIds.includes(item.id) || Boolean(item.text.trim()))
            .map(item => bubbleIds.includes(item.id) ? { ...item, isStreaming: false, streamingDone: true } : item));
        }
      }
      return isTerminalDelivery(delivery);
    } catch {
      // The original POST remains unresolved after a failed read.
      if (isCurrent()) updateDelivery(id, 'unknown');
      return false;
    }
  }, [bindHttpReply, chatRequests, queueHttpReply, updateDelivery]);

  useEffect(() => {
    let active = true;
    const polling = new ChatReceiptPolling(reconcileChat, id => updateDelivery(id, 'unknown'));
    receiptPolling.current = polling;
    const recover = async () => {
      const { backendBase } = await getClientConfig();
      if (!active) return;
      const charId = getActiveCharacterInfo().id;
      if (receiptScope.current && receiptScope.current.charId !== charId) return;
      const journal = JSON.stringify([backendBase, charId]);
      receiptScope.current ??= { backend: backendBase, journal, charId };
      const ids = [...new Set([...pendingChatIds(localStorage, backendBase), ...pendingChatIds(localStorage, journal)])]
        .filter(id => !canonicalRequests.current.has(id));
      for (const id of ids) if (!chatRequests.has(id)) polling.observe(id);
    };
    const cancel = () => {
      active = false;
      receiptScope.current = undefined;
      polling.clear();
    };
    void recover();
    const unsubConfig = onClientConfigChange(cancel);
    const unsubscribe = wsClient.on('state', connection => {
      if (connection === 'connected') void recover();
    });
    return () => { cancel(); unsubConfig(); unsubscribe(); };
  }, [chatRequests, reconcileChat, updateDelivery]);

  const reconcileHistory = useCallback(() => {
    // Binding refreshes the bounded map's insertion order; iterate a snapshot.
    for (const [msgId, turnId] of [...canonicalTurnsRef.current]) {
      if (historyLocalIdsByTurnRef.current.has(turnId)) bindHttpReply({ msg_id: msgId, turn_id: turnId });
    }
    for (const [id, identity] of recoveryIdentities.current) {
      if (identity.turn_id && historyLocalIdsByTurnRef.current.has(identity.turn_id)) {
        bindHttpReply(identity);
        updateDelivery(id, 'completed', 'rendered', identity);
      }
    }
  }, [bindHttpReply, updateDelivery]);

  // Dream 打开期间屏蔽 channel_message
  const dreamActiveRef = useRef(dreamActive);
  useEffect(() => { dreamActiveRef.current = dreamActive; }, [dreamActive]);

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

  const inputTimer = useRef(createLatestTimer());
  const onInputChange = (v: string) => {
    setInput(v);
    engine.markInteraction();
    if (state.focus !== '看你打字') engine.setLocalFocus('看你打字');
    inputTimer.current.schedule(() => engine.setLocalFocus('看你'), 2500);
  };

  useEffect(() => () => inputTimer.current.cancel(), [engine]);

  const rememberPending = async (requestId: string) => {
    await getClientConfig();
    const scope = receiptScope.current;
    if (!scope || scope.charId !== getActiveCharacterInfo().id || !mountedRef.current) return false;
    rememberChatRequest(localStorage, scope.journal, requestId, true);
    return true;
  };

  const send = async (retry?: ChatMsg) => {
    const t = retry?.retryDraft?.text ?? input.trim();
    if (preparingRef.current) return;
    if (retry?.retryDraft?.attachments.length || (!retry && attachments.length)) { await doUpload(retry); return; }
    if (!t) return;
    if (retry && (!canResendChat(retry.delivery) || !retry.retryDraft || replacedRequests.current.has(retry.id))) return;
    const quote = retry?.retryDraft?.quote ?? (retry ? undefined : replyTarget);
    const userId = newChatRequestId();
    const token = chatRequests.begin(userId);
    if (!token) return;
    if (retry) {
      setBoundedMapEntry(replacedRequests.current, retry.id, userId, MAX_WS_MSG_ID_MAPPINGS);
      receiptPolling.current?.finish(retry.id);
    }
    if (chatRequests.size > 1) replyFallbacks.disableLegacySendMatching();
    const replyTo = quote
      ? { text: truncateForReplyTo(quote.text), ts: quote.time / 1000, message_id: quote.messageId }
      : undefined;
    if (!retry) { setInput(''); setReplyTarget(null); }
    setMessages(m => retry
      ? m.map(item => item.id === retry.id ? { ...item, id: userId, delivery: 'sending', replyAvailability: undefined, replyIdentity: undefined } : item)
      : [...m, { id: userId, role: 'user', text: t, time: Date.now(), requestId: userId, delivery: 'sending',
          replyTo: quote ?? undefined, retryDraft: { text: t, attachments: [], quote: quote ?? undefined } }]);
    chatSessionMetrics.recordTurn();
    engine.setLocalFocus('想事情');
    try {
      if (!await rememberPending(userId) || !chatRequests.isCurrent(token)) return;
      const response = await sendChat(t, replyTo, undefined, undefined, userId);
      if (!mountedRef.current || !receiptScope.current) return;
      if (safeChatPrefix(response.reply) !== response.reply || (response.request_id && response.request_id !== userId)) {
        throw new Error('Invalid chat response');
      }
      if (!chatRequests.isCurrent(token)) {
        if (response.msg_id && canonicalRequests.current.get(userId) === response.msg_id) bindHttpReply(response);
        else if (recoveryIdentities.current.has(userId) && !canonicalRequests.current.has(userId)) {
          queueHttpReply({ ...response, request_id: userId }, 'send');
        }
        return;
      }
      queueHttpReply(response, 'send', token);
    } catch (err) {
      if (!mountedRef.current || replacedRequests.current.has(userId) || canonicalRequests.current.has(userId)) return;
      if (!chatRequests.settle(token) && !streamByRequest.current.has(userId)) return;
      if (err instanceof SessionPreparationError) {
        updateDelivery(userId, 'not_executed');
        setDraftError(err.message);
      } else if (err === 'CHAT_NOT_EXECUTED') {
        updateDelivery(userId, 'not_executed');
        const text = await describeDreamBlockedChat();
        setMessages(prev => [...prev, { id: newId(), role: 'system', text, time: Date.now() }]);
      } else {
        updateDelivery(userId, 'unknown');
        receiptPolling.current?.observe(userId);
      }
    }
  };
  sendRef.current = send;

  const doUpload = async (retry?: ChatMsg) => {
    if (retry && (!canResendChat(retry.delivery) || !retry.retryDraft || replacedRequests.current.has(retry.id))) return;
    const submitted = retry?.retryDraft?.attachments ?? attachments;
    const quote = retry?.retryDraft?.quote ?? (retry ? undefined : replyTarget);
    const userId = newChatRequestId();
    const token = chatRequests.begin(userId);
    if (!token) return;
    if (retry) {
      setBoundedMapEntry(replacedRequests.current, retry.id, userId, MAX_WS_MSG_ID_MAPPINGS);
      receiptPolling.current?.finish(retry.id);
    }
    if (chatRequests.size > 1) replyFallbacks.disableLegacySendMatching();
    // Image filenames are opaque hashes; show a neutral label instead.
    const filename = submitted.every(item => attachmentKind(item.filename) === 'image')
      ? t('chat.attachments.images')
      : submitted.map(item => item.filename).join(', ');
    const userMessage = retry?.retryDraft?.text ?? input.trim();
    const placeholderText = userMessage
      ? `📎 ${filename}\n${userMessage}`
      : `📎 ${filename}`;
    setMessages(prev => retry ? prev.map(item => item.id === retry.id ? { ...item, id: userId, delivery: 'sending', replyAvailability: undefined, replyIdentity: undefined } : item) : [...prev, {
      retryDraft: { text: userMessage, attachments: submitted, quote: quote ?? undefined },
      delivery: 'sending',
      id: userId, role: 'user', text: placeholderText, time: Date.now(), replyTo: quote ?? undefined, attachmentPreview: submitted.length === 1 ? submitted[0].preview : undefined,
    }]);
    if (!retry) {
      setInput('');
      setReplyTarget(null);
      setAttachments([]);
      attachmentsRef.current = [];
    }
    setDraftError(null);
    chatSessionMetrics.recordTurn();
    engine.setLocalFocus('想事情');
    try {
      // 引用只走结构化 reply_to（与普通发送同契约），message 保持用户纯净正文。
      const replyTo = quote
        ? { text: truncateForReplyTo(quote.text), ts: quote.time / 1000, message_id: quote.messageId }
        : undefined;
      if (!await rememberPending(userId) || !chatRequests.isCurrent(token)) return;
      const resp = await uploadDocument(submitted.map(({ filePath, filename, dataB64 }) => ({ filePath, filename, dataB64 })), userMessage, userId, replyTo);
      if (!mountedRef.current || !receiptScope.current) return;
      if (safeChatPrefix(resp.reply) !== resp.reply || (resp.request_id && resp.request_id !== userId)) {
        throw new Error('Invalid chat response');
      }
      if (!chatRequests.isCurrent(token)) {
        if (resp.msg_id && canonicalRequests.current.get(userId) === resp.msg_id) bindHttpReply(resp);
        else if (recoveryIdentities.current.has(userId) && !canonicalRequests.current.has(userId)) {
          queueHttpReply({ ...resp, request_id: userId }, 'upload');
        }
        return;
      }
      queueHttpReply(resp, 'upload', token);
    } catch (err: unknown) {
      if (!mountedRef.current || replacedRequests.current.has(userId) || canonicalRequests.current.has(userId)) return;
      if (!chatRequests.settle(token) && !streamByRequest.current.has(userId)) return;
      if (err instanceof SessionPreparationError) {
        updateDelivery(userId, 'not_executed');
        setDraftError(err.message);
      } else if (err === 'CHAT_NOT_EXECUTED') updateDelivery(userId, 'not_executed');
      else {
        updateDelivery(userId, 'unknown');
        receiptPolling.current?.observe(userId);
      }
    }
  };

  const addDrafts = (added: DraftAttachment[]) => {
    try {
      const next = mergeAttachments(attachmentsRef.current, added);
      attachmentsRef.current = next;
      setAttachments(next);
    } catch (error) { setDraftError(t((error as Error).message as Parameters<typeof t>[0])); }
  };

  const stagePaths = async (paths: string[]) => {
    if (preparingRef.current) return;
    preparingRef.current = true;
    setPreparing(true);
    setDraftError(null);
    try {
      const drafts = paths.map(filePath => ({ id: crypto.randomUUID(), filePath, filename: filePath.split(/[\\/]/).pop() || filePath }));
      mergeAttachments(attachments, drafts);
      const ready = await Promise.all(drafts.map(async item => ({ ...item,
        preview: /\.(png|jpe?g|gif|webp)$/i.test(item.filename) ? await previewChatAttachment(item.filePath) : undefined,
      })));
      addDrafts(ready);
    } catch (error) {
      const key = (error as Error).message;
      setDraftError(key?.startsWith('chat.attachments.') ? t(key as Parameters<typeof t>[0]) : t('chat.attachments.readFailed'));
    } finally { preparingRef.current = false; setPreparing(false); }
  };

  const pickAttachment = async (image: boolean) => {
    setShowAttachMenu(false);
    try {
      const picked = await open({ multiple: image, filters: [{ name: t(image ? 'chat.attachments.images' : 'chat.attachments.documents'), extensions: image ? ['png', 'jpg', 'jpeg', 'gif', 'webp'] : UPLOAD_ALLOWED_EXTS.map(ext => ext.slice(1)) }] });
      if (picked) await stagePaths(typeof picked === 'string' ? [picked] : picked);
    } catch { setDraftError(t('chat.attachments.readFailed')); }
  };
  const onClickAttach = () => pickAttachment(false);
  const onClickImage = () => pickAttachment(true);
  const handleDropPaths = (paths: string[]) => { void stagePaths(paths); };

  const pasteAttachments = async (files: File[]) => {
    if (preparingRef.current) return;
    preparingRef.current = true;
    setPreparing(true);
    setDraftError(null);
    try { addDrafts(await Promise.all(files.map(fileToDraft))); }
    catch (error) { setDraftError(t((error as Error).message as Parameters<typeof t>[0]) || t('chat.attachments.readFailed')); }
    finally { preparingRef.current = false; setPreparing(false); }
  };

  const handleDropPathsRef = useRef(handleDropPaths);
  useEffect(() => { handleDropPathsRef.current = handleDropPaths; }, [handleDropPaths]);

  useEffect(() => {
    let cancelled = false;
    let unlistenFn: (() => void) | null = null;
    (async () => {
      const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === 'enter' || payload.type === 'over') {
          setIsDraggingOver(true);
        } else if (payload.type === 'leave') {
          setIsDraggingOver(false);
        } else if (payload.type === 'drop') {
          setIsDraggingOver(false);
          handleDropPathsRef.current(payload.paths);
        }
      });
      // If cleanup ran before await resolved (StrictMode double-invoke race),
      // unregister the listener immediately instead of storing it.
      if (cancelled) { unlisten(); } else { unlistenFn = unlisten; }
    })();
    return () => { cancelled = true; if (unlistenFn) unlistenFn(); };
  }, []);

  const currentHue = MOOD_HUE[state.mood];
  const herDataUrl = characterAvatarDataUrl ?? avatars.her.dataUrl;
  const youDataUrl = avatars.you.dataUrl;
  const youVisible = avatars.you.visible;
  const fontSizes = { assistant: chatFontSize, user: chatFontSize };
  const resolvedMainLayout: MainLayoutId = compactLayout ? 'stack' : mainLayout;
  const isSideComposer = resolvedMainLayout === 'workbench';
  const isHud = resolvedMainLayout === 'hud';
  const { mounts: designMounts } = useDesignMounts();
  const designRegion = (id: 'chat.header' | 'chat.transcript' | 'chat.composer', content: ReactNode) => {
    const mount = designMounts[id];
    return mount ? createPortal(hidden ? <div hidden>{content}</div> : content, mount, `design-${id}`) : content;
  };

  return (
    <div ref={rootRef} className="chat-panel" data-main-layout={resolvedMainLayout} style={{
      position: 'relative', height: '100%', minHeight: 0,
      minWidth: 0,
      background: avatars.chatBackground?.dataUrl ? 'transparent' : 'var(--paper)',
      overflow: 'hidden',
      ...mainLayoutGrid(resolvedMainLayout),
      ...(hidden ? { display: 'none' } : {}),
    }}>
      {/* HEADER */}
      {designRegion('chat.header', headerVisible && (
        <div data-chat-region="header" style={{
          gridArea: 'header', minWidth: 0,
          padding: '20px 28px 14px', borderBottom: '1px solid var(--paper-edge)',
          ...(isHud ? { borderRight: '1px solid var(--paper-edge)', borderBottom: 'none', overflowY: 'auto' } : {}),
          background: avatars.chatBackground?.dataUrl ? 'oklch(from var(--paper) l c h / 0.75)' : 'var(--paper)',
          display: 'flex', alignItems: 'flex-start', gap: 16,
        }}>
          <BreathingAvatar engine={engine} hue={currentHue} size={50} dataUrl={herDataUrl} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <h1 className="serif" style={{ margin: 0, fontSize: chatThemeFontSize(28), fontWeight: 600, color: 'var(--ink)', letterSpacing: -0.4 }}>
                对话
              </h1>
              <span className="mono" style={{ fontSize: chatThemeFontSize(10.5), color: 'var(--ink-3)', letterSpacing: 1.3 }}>
                CHAPTER · {new Date().toLocaleDateString(language, { month: 'long', day: 'numeric' }).toUpperCase()}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <Tag hue={currentHue}>{MOOD_LABEL_EN[state.mood]}</Tag>
              <Tag variant="outline">{FOCUS_LABEL_EN[state.focus] || state.focus.toUpperCase()}</Tag>
              <Tag variant="outline" hue={state.presence === 'active' ? 145 : state.presence === 'idle' ? 80 : 30}>
                {state.presence.toUpperCase()}
              </Tag>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            <Btn icon="settings" dense onClick={onOpenPrefs}>偏好</Btn>
            <span className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-4)', letterSpacing: 1.4 }}>
              {messages.filter(m => m.role === 'user' || m.role === 'assistant').length} ENTRIES
            </span>
            {historyStatus.kind === 'loading' && (
              <span className="mono" style={{ fontSize: chatThemeFontSize(9), color: 'var(--ink-4)', letterSpacing: 1 }}>载入中…</span>
            )}
            {historyStatus.kind === 'error' && (
              <span className="mono" title={historyStatus.detail} style={{ fontSize: chatThemeFontSize(9), color: 'oklch(0.52 0.14 20)', letterSpacing: 1, cursor: 'default' }}>
                历史 · {historyStatus.category === 'network' ? '网络错误'
                  : historyStatus.category === 'unauthorized' ? (historyStatus.statusCode != null ? String(historyStatus.statusCode) : '401')
                  : '格式异常'}
              </span>
            )}
          </div>
        </div>
      ))}

      {/* MESSAGES */}
      {designRegion('chat.transcript', <ChatMessageList {...{ artifactNotice, avatars, chatOpacity, chatRequests, currentHue, engine, fontSizes, herDataUrl, hidden, historyRetryCountdown, historyStatus, init, isHud, isLoadingMore, loadMore, loadMoreError, loading, messages, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, onScroll, preparing, reasoningCache, reasoningStarts, reasoningVisible, scrollRef, send, showEmotionAccent, showEmotionLabel, t, toolActivityVisible, ttsEnabled, typing, wakeLoading, youDataUrl, youVisible }} />)}


      {artifactPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={artifactPreview.filename}
          onClick={() => setArtifactPreview(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 80,
            background: 'oklch(0.20 0.02 60 / 0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 24,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: 'min(92vw, 1100px)', height: 'min(86vh, 900px)',
              background: 'var(--paper)', border: '1px solid var(--paper-edge)',
              borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column',
              boxShadow: '0 18px 48px oklch(0.30 0.04 60 / 0.28)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: '1px solid var(--paper-edge)' }}>
              <span className="mono" style={{ flex: 1, fontSize: chatThemeFontSize(11), color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{artifactPreview.filename}</span>
              <button type="button" onClick={() => setArtifactPreview(null)} style={{ background: 'transparent', border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-xs)', cursor: 'pointer', color: 'var(--ink-3)', padding: '2px 8px', fontSize: chatThemeFontSize(11) }}>{t('chat.artifacts.close')}</button>
            </div>
            <iframe
              sandbox=""
              referrerPolicy="no-referrer"
              title={artifactPreview.filename}
              srcDoc={artifactPreview.html}
              style={{ width: '100%', flex: 1, minHeight: 0, border: 'none', background: '#fff' }}
            />
          </div>
        </div>
      )}

      {/* 气泡右键菜单：cc-tasks/36，全局单例，onMouseDown stopPropagation 避免点击项时被外部关闭逻辑抢先卸载 */}
      {ctxMenu && (
        <BubbleContextMenu x={ctxMenu.x} y={ctxMenu.y}>
          <button onClick={() => onReplyToMsg(ctxMenu.msg)} style={{
            display: 'block', width: '100%', textAlign: 'left',
            padding: '8px 10px', background: 'transparent', border: 'none', cursor: 'pointer',
            color: 'var(--ink)', borderRadius: 'var(--radius-sm)', fontFamily: 'inherit', fontSize: chatThemeFontSize(12.5),
          }}
            onMouseEnter={e => (e.currentTarget as any).style.background = 'var(--paper-3)'}
            onMouseLeave={e => (e.currentTarget as any).style.background = 'transparent'}>
            {t('chat.contextMenu.reply')}
          </button>
          <button disabled={!deletableBubbleTurn(messages.find(item=>item.id===ctxMenu.msg.id) ?? ctxMenu.msg)} title={deletableBubbleTurn(messages.find(item=>item.id===ctxMenu.msg.id) ?? ctxMenu.msg) ? undefined : t('chat.control.deleteUnavailable')} style={{display:'block',width:'100%',textAlign:'left',padding:'8px 10px',background:'transparent',border:0,color:'var(--ink)',font:'inherit',cursor:'pointer'}} onClick={()=>{setDeleteTurn(deletableBubbleTurn(messages.find(item=>item.id===ctxMenu.msg.id) ?? ctxMenu.msg));setCtxMenu(null);}}>{t('chat.control.delete')}</button>
          <button onClick={() => onCopyMsg(ctxMenu.msg)} style={{
            display: 'block', width: '100%', textAlign: 'left',
            padding: '8px 10px', background: 'transparent', border: 'none', cursor: 'pointer',
            color: 'var(--ink)', borderRadius: 'var(--radius-sm)', fontFamily: 'inherit', fontSize: chatThemeFontSize(12.5),
          }}
            onMouseEnter={e => (e.currentTarget as any).style.background = 'var(--paper-3)'}
            onMouseLeave={e => (e.currentTarget as any).style.background = 'transparent'}>
            {t('chat.contextMenu.copy')}
          </button>
        </BubbleContextMenu>
      )}

      {/* INPUT */}
      {designRegion('chat.composer', <ChatComposerBar {...{ archiveRequest, attachments, avatars, chatFontSize, compactLayout, controlRereadDates, currentHue, deleteTurn, deletedLocalIds, draftError, handleMicClick, hidden, hiddenTurns, input, isHud, isSideComposer, loading, messages, onClickAttach, onClickImage, onInputChange, onOpenRoom, pasteAttachments, preparing, rawSetMessages, refreshHistory, replyTarget, retireStoppedRequest, send, setAttachments, setDeleteTurn, setDraftError, setReplyTarget, setShowAttachMenu, setStopButtonMount, showAttachMenu, state, stopButtonMount, t, voice }} />)}


      {isDraggingOver && (
        <div style={{
          position: 'absolute', inset: 0,
          background: 'oklch(0.95 0.04 60 / 0.85)',
          border: '3px dashed oklch(0.55 0.13 60)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 100, pointerEvents: 'none',
          borderRadius: 'inherit',
        }}>
          <div className="serif" style={{
            fontSize: chatThemeFontSize(18), fontWeight: 600, color: 'var(--ink)',
            letterSpacing: 0.5,
          }}>
            松开发送文件
          </div>
        </div>
      )}
    </div>
  );
}
