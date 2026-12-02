/* ============================================================
 * ChatPanel — 聊天窗口
 * Phase 2c+: 按日文件懒加载历史，滚顶继续往前拉
 * ============================================================ */

import { BubbleContextMenu, deletableBubbleTurn } from './BubbleContextMenu';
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

function splitReply(text: string): string[] {
  return splitReplyParagraphs(text);
}

function mainLayoutGrid(layout: MainLayoutId): CSSProperties {
  switch (layout) {
    case 'workbench':
      return {
        display: 'grid',
        gridTemplateAreas: '"header composer" "transcript composer"',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(230px, 0.42fr)',
        gridTemplateRows: 'auto minmax(0, 1fr)',
      };
    case 'hud':
      return {
        display: 'grid',
        gridTemplateAreas: '"header transcript" "composer transcript"',
        gridTemplateColumns: 'minmax(210px, 0.55fr) minmax(0, 1.45fr)',
        gridTemplateRows: 'minmax(0, 1fr) auto',
      };
    default:
      return {
        display: 'grid',
        gridTemplateAreas: '"header" "transcript" "composer"',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gridTemplateRows: 'auto minmax(0, 1fr) auto',
      };
  }
}

// 引用预览条展示用的短截断，与发送时按契约做的 200 字截断（见 truncateForReplyTo）无关。
function truncateForPreview(text: string, max = 60): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

// reply_to.text 契约截断至 200 字（Emerald-presence docs/backend-integration.md）。
function truncateForReplyTo(text: string, max = 200): string {
  return text.trim().slice(0, max);
}

// Strip leading parenthetical action/narration blocks so that raw HTTP reply and
// cleaned message_segments content can be matched against each other for dedup.
function normalizeForDedup(text: string): string {
  return text
    .replace(/^([（(][^）)\n]*[）)]\s*)+/, '')
    .replace(/^(\*[^*\n]*\*\s*)+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .toLowerCase();
}

// ── 日期工具 ────────────────────────────────────────────────────────────────

function todayStr() {
  return format(new Date(), 'yyyy-MM-dd');
}

function formatDateCN(dateStr: string): string {
  const d = parseISO(dateStr);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

// ── 消息类型 ────────────────────────────────────────────────────────────────

interface ChatMsg {
  toolActivities?: ToolActivity[];
  narration?: boolean;
  id: string;
  role: 'user' | 'assistant' | 'system' | 'divider' | 'raw_fallback' | 'no_more';
  requestId?: string;
  historyDate?: string;
  attachmentPreview?: string;
  delivery?: ChatDelivery;
  quotaExhausted?: boolean;
  replyAvailability?: ReplyAvailability;
  replyIdentity?: ReplyIdentity;
  retryDraft?: { text: string; attachments: DraftAttachment[]; quote?: { text: string; time: number; messageId?: string } };
  text: string;
  time: number;
  speakerId?: string; // char_id; absent = owner (right bubble)
  replyTo?: { text: string; time: number; messageId?: string };
  moodHue?: number;
  moodLabel?: string;
  deleted?: string;
  meta?: string;
  // message_segments correlation
  wsMsgId?: string;
  turnId?: string;
  userTurnId?: string;
  reasoningPending?: boolean;
  segments?: NarrativeSegment[];
  segmentedContent?: string;
  // Artifacts also come from history; stickers remain live-only.
  sticker?: StickerPayload;
  artifacts?: ChatArtifactPayload[];
  // Snapshot at live-message arrival. History and previously rendered turns
  // deliberately keep this false, even if the user later enables auto-play.
  autoPlayTts?: boolean;
  // 流式气泡：token 逐字到达时为 true，canonical channel_message 到达后清除
  isStreaming?: boolean;
  // 流结束（stream_end 到达）但 canonical 尚未替换：光标关闭，内容仍为原始 token
  streamingDone?: boolean;
}

interface FallbackRecord {
  sourceKind: 'send' | 'wake' | 'upload';
  msgId?: string;
  normalizedHash: string;
  renderedAt: number;
  renderedMsgIds: string[];
}

interface RealityChannelMessage extends RealityMessageScope {
  request_id?: string;
  turn_id?: string;
  content: string;
  msg_id: string;
  source?: string;
  sticker?: StickerPayload;
  artifacts?: ChatArtifactPayload[];
}

interface PendingRealitySegments {
  content: string;
  segments: NarrativeSegment[];
  receivedAt: number;
}

interface ParkedRealityMessage extends RealityChannelMessage {
  pendingSegments?: PendingRealitySegments;
}

const MAX_PARKED_REALITY_MESSAGES = 50;
const MAX_WS_MSG_ID_MAPPINGS = 200;

function pruneStalePendingSegments(map: Map<string, PendingRealitySegments>, now = Date.now()) {
  prunePendingSegments(map, now);
}

let _msgIdCounter = 0;
function newId() { return `m-${Date.now()}-${++_msgIdCounter}`; }

// Module-level session guard: ChatPanel can remount mid-session (e.g. when Dream opens/closes).
// This flag ensures desktop_wake fires at most once per page/window session regardless of remounts.
let _desktopWakeFired = false;

// ── 历史加载状态 ─────────────────────────────────────────────────────────────

type HistoryStatus =
  | { kind: 'loading' }
  | { kind: 'ok' }
  | { kind: 'empty' }
  | { kind: 'error'; category: 'network' | 'unauthorized' | 'malformed'; statusCode: number | null; detail: string };

// Rust returns "HTTP 401 Unauthorized" / "HTTP 403 Forbidden" via format!("HTTP {}", resp.status())
function classifyHistoryError(err: unknown): { category: 'network' | 'unauthorized' | 'malformed'; statusCode: number | null; detail: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  const codeMatch = msg.match(/\bHTTP (\d{3})\b/);
  const statusCode = codeMatch ? parseInt(codeMatch[1], 10) : null;
  if (statusCode === 401 || statusCode === 403
    || lower.includes('unauthorized') || lower.includes('unauthenticated') || lower.includes('forbidden')) {
    return { category: 'unauthorized', statusCode, detail: msg };
  }
  if (lower.includes('json') || lower.includes('parse') || lower.includes('serde') || lower.includes('invalid')) {
    return { category: 'malformed', statusCode, detail: msg };
  }
  return { category: 'network', statusCode, detail: msg };
}

// 409（对方正在做梦、guard 拒绝聊天）时消费 GET /dream/state 的结构化字段，取代旧的一律
// "正在做梦中，请先退出梦境再聊天"文案（cc-tasks/34 §3，接后端 Brief 94 §2 已落地字段）。
// 旧后端没有这些字段、或二次请求也失败时，降级回原文案，不崩。
async function describeDreamBlockedChat(): Promise<string> {
  try {
    const state = await dreamGetState();
    if (state.stuck) {
      return '（梦境状态异常，可尝试重启后端）';
    }
    if (state.dream_state === 'dreaming') {
      if (typeof state.since === 'number') {
        return `（对方正在做梦，自 ${format(new Date(state.since * 1000), 'HH:mm')} 开始，请稍后再聊）`;
      }
      return '（正在做梦中，请先退出梦境再聊天）';
    }
    if (state.dream_state === 'cooldown' && typeof state.expected_end === 'number') {
      return `（对方刚从梦中醒来，预计 ${format(new Date(state.expected_end * 1000), 'HH:mm')} 恢复聊天）`;
    }
    return '（正在做梦中，请先退出梦境再聊天）';
  } catch {
    return '（正在做梦中，请先退出梦境再聊天）';
  }
}

// ── 把单日 entries 转成消息列表 ──────────────────────────────────────────────

function entriesToMsgs(dateStr: string, entries: ChatLogEntry[], rawFallback: boolean): ChatMsg[] {
  if (rawFallback) {
    return [{
      id: stableHistoryId({ date: dateStr, entryIndex: 0, role: 'raw_fallback' }), role: 'raw_fallback', text: `(${formatDateCN(dateStr)}：早期格式，无法显示)`, time: 0, historyDate: dateStr,
    }];
  }
  const msgs: ChatMsg[] = [];
  entries.forEach((entry, entryIndex) => {
    const ts = typeof entry.ts === 'number'
      ? entry.ts * 1000
      : (() => {
        const [h, min] = entry.time.split(':').map(Number);
        const d = parseISO(dateStr);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, min).getTime();
      })();

    if (isToolActivity(entry.tool_activity)) {
      const activity = entry.tool_activity;
      const chain = msgs.find(message => message.toolActivities?.[0]?.chain_id === activity.chain_id);
      if (chain) chain.toolActivities = mergeToolActivity(chain.toolActivities!, activity);
      else msgs.push({ id: stableHistoryId({ date: dateStr, entryIndex, role: 'assistant', chainId: activity.chain_id }), role: 'system', text: '', time: ts, turnId: entry.turn_id ?? activity.turn_id, historyDate: dateStr, toolActivities: [activity] });
    }
    if (entry.user) {
      msgs.push({ id: stableHistoryId({ date: dateStr, entryIndex, role: 'user', turnId: entry.turn_id, requestId: entry.request_id }), role: 'user', text: historyVisibleText(entry.user), time: ts, turnId: entry.turn_id, userTurnId: entry.user_turn_id, requestId: entry.request_id, historyDate: dateStr, replyTo: historyReplyTo(entry) });
    }
    historyAssistantParts(entry).forEach(({ text, artifacts }, partIndex) => {
      if (safeChatPrefix(text) !== text) return;
      const narration = entry.entry_kind === 'narration';
      msgs.push({ id: stableHistoryId({ date: dateStr, entryIndex, partIndex, role: narration ? 'narration' : 'assistant', turnId: entry.turn_id }), role: narration ? 'system' : 'assistant', narration, text, artifacts, time: ts, turnId: entry.turn_id, historyDate: dateStr });
    });
  });
  // Backend emits tool entries before their turn entry ([tool, turn]); the
  // render order must be user -> tool -> assistant, so re-group by turn_id
  // (user_turn_id as the read-only fallback key for unanswered turns).
  return groupToolsIntoTurns(msgs);
}

function dividerMsg(dateStr: string): ChatMsg {
  return { id: `divider:${dateStr}`, role: 'divider', historyDate: dateStr, text: `── ${formatDateCN(dateStr)} ──`, time: 0 };
}

// ── UI 组件 ─────────────────────────────────────────────────────────────────

function iconForFilename(name: string): string {
  const lower = name.toLowerCase();
  if (/\.(png|jpg|jpeg|gif|webp|bmp)$/.test(lower)) return 'attach';
  if (/\.(txt|md|docx|doc|pdf)$/.test(lower)) return 'attach';
  return 'attach';
}

// ── 流式气泡渲染 ─────────────────────────────────────────────────────────────

function StreamTagBox({ raw, done }: { raw: string; done: boolean }) {
  // 把 <say>, </do> 等标签以小徽章形式展示；half-tag（done=false）显示为待完成状态
  const label = raw.replace(/^<\/?/, '').replace(/>$/, '');
  return (
    <span style={{
      display: 'inline-block',
      fontSize: '0.75em',
      padding: '1px 5px',
      margin: '0 2px',
      borderRadius: 'var(--radius-xs)',
      background: done ? 'var(--paper-3)' : 'oklch(0.88 0.04 60 / 0.6)',
      color: 'var(--ink-3)',
      opacity: done ? 0.7 : 0.5,
      fontFamily: 'var(--font-mono, monospace)',
      letterSpacing: 0,
      verticalAlign: 'middle',
      animation: done ? undefined : 'streaming-pulse 1s ease-in-out infinite',
    }}>{label}</span>
  );
}

function renderStreamingContent(text: string, isDone: boolean): ReactNode {
  if (!text) return isDone ? null : <TypingDots color="var(--ink-3)" />;

  const nodes: ReactNode[] = [];
  // Preserve narrative badges while rendering whitelisted styles as tokens arrive.
  const parts = text.split(/(<\/?(?:say|do|think|narration)>)/g);
  parts.forEach((part, index) => {
    if (/^<\/?(?:say|do|think|narration)>$/.test(part)) {
      nodes.push(<StreamTagBox key={index} raw={part} done />);
    } else {
      nodes.push(isDone
        ? <AssistantMarkdown key={index} text={part} />
        : <span key={index}>{renderInlineStyled(streamDisplayText(part))}</span>);
    }
  });
  if (!isDone) nodes.push(<span key="cur" style={{ opacity: 0.6, animation: 'streaming-cursor-blink 0.8s step-end infinite' }}>▌</span>);

  return nodes;
}

function ChatAvatar({ hue, size = 40 }: any) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size}>
      <defs>
        <radialGradient id={`cv-${Math.floor(hue)}-${size}`} cx="42%" cy="38%">
          <stop offset="0%" stopColor={`oklch(0.95 0.04 ${hue})`} />
          <stop offset="100%" stopColor={`oklch(0.75 0.07 ${hue})`} />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="18" fill={`url(#cv-${Math.floor(hue)}-${size})`} stroke={`oklch(0.50 0.06 ${hue} / 0.3)`} strokeWidth="0.8" />
      <circle cx="14.5" cy="19" r="2.2" fill={`oklch(0.22 0.05 ${hue})`} />
      <circle cx="25.5" cy="19" r="2.2" fill={`oklch(0.22 0.05 ${hue})`} />
      <path d="M 15 26 q 5 3 10 0" stroke={`oklch(0.30 0.05 ${hue})`} strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function BreathingAvatar({
  engine,
  hue,
  size,
  dataUrl,
}: {
  engine: any;
  hue: number;
  size: number;
  dataUrl?: string | null;
}) {
  const elemRef = useRef<any>(null);

  useEffect(() => {
    let raf: number;
    const loop = (t: number) => {
      const mood = engine.get().mood;
      const cfg = MOOD_TABLE[mood];
      const scale = 1 + Math.sin(t / cfg.breathePeriod * Math.PI * 2) * cfg.breatheDepth * 0.7;
      if (elemRef.current) {
        elemRef.current.style.transform = `scale(${scale})`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  if (dataUrl) {
    return (
      <img
        ref={elemRef}
        src={dataUrl}
        style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', transition: 'transform 0.12s ease-out' }}
      />
    );
  }

  return (
    <div ref={elemRef} style={{ display: 'inline-flex', transition: 'transform 0.12s ease-out' }}>
      <ChatAvatar hue={hue} size={size} />
    </div>
  );
}

const Bubble = memo(function Bubble({ msg, currentHue, herDataUrl, youDataUrl, youVisible, assistantFontSize, userFontSize, ttsEnabled, showEmotionAccent, showEmotionLabel, chatOpacity = 1, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact }: any) {
  const { t } = useI18n();
  const fromUser = msg.role === 'user';
  const hue = msg.moodHue ?? currentHue;
  const time = msg.time ? new Date(msg.time).toLocaleTimeString('zh', { hour: '2-digit', minute: '2-digit' }) : '';
  const displayText = msg.segmentedContent ?? msg.text;
  const hasText = Boolean(displayText.trim());
  const stickerOnly = Boolean(msg.sticker && !hasText && !msg.artifacts?.length);

  if (msg.role === 'divider') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 0 6px' }}>
        <div style={{ flex: 1, height: 1, background: 'var(--paper-edge)' }} />
        <div className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-3)', letterSpacing: 1.5 }}>{msg.text}</div>
        <div style={{ flex: 1, height: 1, background: 'var(--paper-edge)' }} />
      </div>
    );
  }

  if (msg.role === 'raw_fallback' || msg.role === 'system') {
    return (
      <div style={{ textAlign: 'center', padding: '10px 0' }}>
        <span className="mono" style={{ fontSize: chatThemeFontSize(10.5), color: 'var(--ink-4)', letterSpacing: 0.8 }}>{msg.text}</span>
      </div>
    );
  }

  if (msg.role === 'no_more') {
    return (
      <div style={{ textAlign: 'center', padding: '12px 0 4px' }}>
        <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>没有更早的对话了。</span>
      </div>
    );
  }

  if (fromUser) {
    const attachmentMatch = msg.text.match(/^📎 (.+?)(?:\n([\s\S]*))?$/);
    const isAttachment = attachmentMatch !== null;
    const attachFilename = isAttachment ? attachmentMatch![1] : null;
    const attachNote = isAttachment ? (attachmentMatch![2] ?? '') : '';

    return (
      <div onContextMenu={e => { e.preventDefault(); onBubbleContextMenu?.(msg, e.clientX, e.clientY); }} style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-end', gap: youVisible ? 8 : 0, padding: '8px 0' }}>
        <div style={{ maxWidth: '78%' }}>
          <div className="mono" style={{ fontSize: chatThemeFontSize(9.5), letterSpacing: 1.4, color: 'var(--ink-3)', textAlign: 'right', marginBottom: 4 }}>
            YOU · {time}
          </div>
          {msg.replyTo && <div className="chat-sent-quote">{truncateForPreview(msg.replyTo.text, 200)}</div>}
          <div style={{
            padding: '10px 14px',
            background: `color-mix(in srgb, var(--ink) ${chatOpacity * 100}%, transparent)`, color: 'var(--paper)',
            borderRadius: '6px 6px 1px 6px',
            fontSize: userFontSize, lineHeight: 1.55,
            boxShadow: '0 4px 12px oklch(0.30 0.04 60 / 0.18)',
            whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word',
          }}>
            {isAttachment ? (
              <div>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '6px 10px',
                  background: 'oklch(0.95 0.02 60 / 0.25)',
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: attachNote ? 6 : 0,
                }}>
                  {msg.attachmentPreview ? <img src={msg.attachmentPreview} alt={attachFilename!} style={{ width: 140, maxHeight: 140, objectFit: 'contain', borderRadius: 4 }} /> : <Icon name={iconForFilename(attachFilename!)} size={16} />}
                  <span style={{ fontSize: userFontSize - 1, fontWeight: 500, opacity: 0.9 }}>{attachFilename}</span>
                </div>
                {attachNote && <div style={{ fontSize: userFontSize }}>{normalizeChatDisplayText(attachNote)}</div>}
              </div>
            ) : normalizeChatDisplayText(msg.text)}
          </div>
        </div>
        {youVisible && (
          <div style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', border: '1px solid var(--paper-edge)' }}>
            {youDataUrl ? (
              <img src={youDataUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ width: '100%', height: '100%', background: 'var(--paper-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: chatThemeFontSize(14), fontWeight: 600, color: 'var(--ink-3)', fontFamily: 'var(--font-serif)' }}>Y</div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', gap: 10, padding: '8px 0', alignItems: 'flex-start' }}>
      <div style={{ paddingTop: 14, flexShrink: 0 }}>
        {herDataUrl ? (
          <img src={herDataUrl} style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover' }} />
        ) : (
          <ChatAvatar hue={hue} size={36} />
        )}
      </div>
      <div style={{ flex: 1, maxWidth: 'calc(100% - 60px)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
          <span className="mono" style={{ fontSize: chatThemeFontSize(9.5), letterSpacing: 1.4, color: 'var(--ink-3)' }}>HIM · {time}</span>
          {showEmotionLabel && msg.moodLabel && <Tag hue={hue}>{msg.moodLabel}</Tag>}
        </div>
        {hasText && ttsEnabled && !msg.isStreaming && (
          <div style={{ marginBottom: 8 }}>
            <VoiceMessageBar text={displayText} messageId={msg.wsMsgId} emotion={msg.moodLabel?.toLowerCase() ?? 'neutral'} fontSize={assistantFontSize} autoPlay={Boolean(msg.autoPlayTts)} scene="chat" />
          </div>
        )}
        {msg.sticker && (
          <div
            onContextMenu={e => {
              e.preventDefault();
              onBubbleContextMenu?.(msg, e.clientX, e.clientY);
            }}
            style={{
              display: 'inline-block',
              width: 'fit-content',
              maxWidth: '100%',
              marginBottom: stickerOnly ? 0 : 8,
            }}
          >
            <img
              src={msg.sticker.data_url}
              alt={msg.sticker.emotion}
              title={msg.sticker.emotion}
              style={{
                display: 'block',
                maxWidth: 'min(132px, 100%)',
                maxHeight: 132,
                width: 'auto',
                height: 'auto',
                objectFit: 'contain',
              }}
            />
          </div>
        )}
        {Array.isArray(msg.artifacts) && msg.artifacts.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: hasText || msg.sticker ? 8 : 0, maxWidth: '100%' }}>
            {msg.artifacts.map((item: ChatArtifactPayload) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  padding: '8px 10px',
                  background: 'var(--paper)',
                  border: '1px solid var(--paper-edge)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {(item.kind === 'image' || /^image\/(png|jpeg|webp)$/.test(item.mime)) && <GeneratedImage artifact={item} />}
                <Icon name={iconForFilename(item.filename)} size={16} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: assistantFontSize - 1, fontWeight: 500, overflowWrap: 'anywhere' }}>{item.filename}</div>
                  <div className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-3)', letterSpacing: 0.6 }}>{item.size} B</div>
                </div>
                {item.previewable && item.kind !== 'image' && !item.mime.startsWith('image/') && (
                  <button type="button" className="mono" onClick={() => onPreviewArtifact?.(item)} style={{ fontSize: chatThemeFontSize(10), padding: '3px 8px', borderRadius: 'var(--radius-xs)', cursor: 'pointer', background: 'transparent', border: '1px solid var(--paper-edge)', color: 'var(--ink-3)' }}>{t('chat.artifacts.preview')}</button>
                )}
                <button type="button" className="mono" onClick={() => onDownloadArtifact?.(item)} style={{ fontSize: chatThemeFontSize(10), padding: '3px 8px', borderRadius: 'var(--radius-xs)', cursor: 'pointer', background: 'transparent', border: '1px solid var(--paper-edge)', color: 'var(--ink-3)' }}>{t('chat.artifacts.download')}</button>
              </div>
            ))}
          </div>
        )}
        {hasText && !(ttsEnabled && !msg.isStreaming) && (
          <div
            onContextMenu={e => {
              e.preventDefault();
              onBubbleContextMenu?.(msg, e.clientX, e.clientY);
            }}
            style={{
              padding: stickerOnly ? 5 : '11px 15px',
              background: `color-mix(in srgb, var(--paper-2) ${chatOpacity * 100}%, transparent)`,
              borderLeft: showEmotionAccent ? `3px solid oklch(0.55 0.13 ${hue})` : '1px solid var(--paper-edge)',
              borderTop: '1px solid var(--paper-edge)',
              borderRight: '1px solid var(--paper-edge)',
              borderBottom: '1px solid var(--paper-edge)',
              borderRadius: '2px 6px 6px 2px',
              fontSize: assistantFontSize, lineHeight: 1.65, color: 'var(--ink)',
              fontFamily: 'var(--font-serif)',
              whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word',
            }}>
            {msg.deleted && (
              <div style={{ textDecoration: 'line-through', opacity: 0.45, fontSize: assistantFontSize - 1.5, marginBottom: 4 }}>{normalizeChatDisplayText(msg.deleted)}</div>
            )}
            {msg.isStreaming
              ? renderStreamingContent(msg.text, msg.streamingDone ?? false)
              : <AssistantMarkdown text={displayText} />
            }
            {msg.meta && (
              <div className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-3)', marginTop: 6, letterSpacing: 0.8 }}>{msg.meta}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

// ── 主组件 ──────────────────────────────────────────────────────────────────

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

  // ── 启动加载 ─────────────────────────────────────────────────────────────

  // 可重入：首次挂载调用一次；historyStatus 落入 error 后，WS connected / 轮询兜底会再次调用。
  const init = useCallback(async (refreshOnly = false) => {
    if (initInFlightRef.current || isLoadingMoreRef.current) {
      if (refreshOnly) historyRefreshPending.current = true;
      return;
    }
    initInFlightRef.current = true;
    const rereadLoaded=controlRereadDates.current;controlRereadDates.current=false;
    const mounted = () => mountedRef.current;
    try {
      const datesResp = await loadChatLogDates();
      if (!mounted()) return;
      availableDatesRef.current = datesResp.dates; // 倒序，最新在前

      const today = todayStr();
      const dates = availableDatesRef.current;

      if (dates.length === 0) {
        setMessages(previous => previous.filter(item => item.delivery || (item.role === 'assistant' && !item.historyDate)));
        loadedDatesRef.current = [];
        setHistoryStatus({ kind: 'empty' });
        noMoreHistoryRef.current = true;
        setNoMoreHistory(true);
        return;
      }

      let msgs: ChatMsg[] = [];
      let firstDate: string;
      const previouslyLoaded = loadedDatesRef.current;

      if (dates.includes(today)) {
        // 拉今日
        const day = await loadChatLogDay(today);
        if (!mounted()) return;
        msgs = entriesToMsgs(today, day.entries, day.raw_fallback);
        loadedDatesRef.current = [today];
        firstDate = today;

        // 不够 10 条，兜底拉前一天
        if (msgs.filter(m => m.role === 'user' || m.role === 'assistant').length < 10) {
          const todayIdx = dates.indexOf(today);
          const prevDate = dates[todayIdx + 1];
          if (prevDate) {
            const prevDay = await loadChatLogDay(prevDate);
            if (!mounted()) return;
            const prevMsgs = entriesToMsgs(prevDate, prevDay.entries, prevDay.raw_fallback);
            msgs = [...prevMsgs, dividerMsg(today), ...msgs];
            loadedDatesRef.current = [prevDate, today];
            firstDate = prevDate;
          }
        }
      } else {
        // 今天没聊，直接拉最近一天
        const recentDate = dates[0];
        const day = await loadChatLogDay(recentDate);
        if (!mounted()) return;
        msgs = entriesToMsgs(recentDate, day.entries, day.raw_fallback);
        loadedDatesRef.current = [recentDate];
        firstDate = recentDate;
      }

      // A visibility change must re-read older loaded pages too, not retain a
      // deleted-page cache after another device restores a round there.
      if (rereadLoaded) {
        for (const date of previouslyLoaded.filter(date=>date<firstDate && dates.includes(date)).sort().reverse()) {
          const day=await loadChatLogDay(date);if(!mounted())return;
          msgs=[...entriesToMsgs(date,day.entries,day.raw_fallback),dividerMsg(firstDate),...msgs];
          loadedDatesRef.current=[date,...loadedDatesRef.current];firstDate=date;
        }
      }

      // A background refresh replaces the recent days while keeping earlier pages already on screen.
      const retainedDates = new Set(refreshOnly ? previouslyLoaded.filter(date => date < firstDate && dates.includes(date)) : []);
      loadedDatesRef.current = [...retainedDates, ...loadedDatesRef.current];
      const noMore = loadedDatesRef.current[0] === dates[dates.length - 1];
      noMoreHistoryRef.current = noMore;
      setNoMoreHistory(noMore);
      const topMarker: ChatMsg = { id: 'history:no_more', role: 'no_more', text: '', time: 0 };
      const recentDivider = dividerMsg(firstDate);

      const historyAssistantCount = msgs.filter(m => m.role === 'assistant').length;
      console.log('[chat] appendSource: history-replay | phase: init | assistantBubbles:', historyAssistantCount, '| totalMsgs:', msgs.length);
      const knownRequestTurns = new Map(recoveryIdentities.current);
      setMessages(previous => {
        const earlier = previous.filter(item => item.historyDate && retainedDates.has(item.historyDate));
        const history = earlier.length ? [...earlier, recentDivider, ...msgs] : [...msgs];
        if (noMore) history.unshift(previous.find(item => item.role === 'no_more') ?? topMarker);
        // 原位对账（Phase C.2）：未落盘气泡/工具/实时回复按因果序插回，
        // 已被历史覆盖的轮次不再尾部重推。规则见 chatHistoryMerge.ts。
        return mergeHistoryMessages({ previous, history, knownRequestTurns });
      });

      // Register canonical turn IDs and hashes for WS cross-path dedup.
      const _histInitNow = Date.now();
      const historyIdsByTurn = new Map<string, string[]>();
      for (const _m of msgs) {
        if (_m.role === 'assistant') {
          if (_m.turnId) {
            const ids = historyIdsByTurn.get(_m.turnId) ?? [];
            ids.push(_m.id);
            historyIdsByTurn.set(_m.turnId, ids);
          }
          const _h = normalizeForDedup(_m.text);
          if (_h) {
            recentHistoryHashesRef.current.set(_h, _histInitNow);
            console.log('[chat] appendSource: history-replay-register | phase: init | hash:', _h, '| textPreview:', _m.text.slice(0, 40));
          }
        }
      }
      historyIdsByTurn.forEach((ids, turnId) => {
        setBoundedMapEntry(historyLocalIdsByTurnRef.current, turnId, ids, MAX_WS_MSG_ID_MAPPINGS);
      });
      reconcileHistory();

      setHistoryStatus({ kind: 'ok' });

      // Phase 2B: 拉取重开问候，每次 window/page session 仅触发一次
      if (!refreshOnly && !_desktopWakeFired) {
        _desktopWakeFired = true;

        // 10min 去抖：跨刷新/重开窗口存活，排除「重登 / F5」误触发的重开问候。
        // 历史加载不受影响（上面已经拉完），只跳过 wake 这一步。
        if (shouldSkipDesktopWake()) {
          console.log('[wake] skip | reason: within WAKE_MIN_GAP_MS of last fired wake');
        } else {
          const lastAssistantMsg = msgs.filter(m => m.role === 'assistant').slice(-1)[0];
          const historyCursorSec = lastAssistantMsg
            ? lastAssistantMsg.time / 1000
            : undefined;
          console.log('[wake] start | historyCursorSec:', historyCursorSec ?? 'none');
          if (mounted()) setWakeLoading(true);
          try {
            const wakeResp = await desktopWake(historyCursorSec);
            markDesktopWakeFired();
            if (mounted() && wakeResp.reply) {
              queueHttpReply({ ...wakeResp, reply: wakeResp.reply }, 'wake');
            } else if (mounted()) {
              console.log('[wake] HTTP response received, no reply, source:', wakeResp.source);
              setWakeLoading(false);
            }
          } catch (wakeErr) {
            console.warn('[chat] desktop_wake 失败:', wakeErr);
            if (mounted()) setWakeLoading(false);
          }
        }
      }
    } catch (err) {
      console.warn('[chat-log] 初始化失败:', err);
      if (mounted()) setHistoryStatus({ kind: 'error', ...classifyHistoryError(err) });
    } finally {
      initInFlightRef.current = false;
      if (mounted() && historyRefreshPending.current) {
        historyRefreshPending.current = false;
        refreshHistory.current();
      }
    }
  }, [reconcileHistory]);
  refreshHistory.current = () => { void init(true); };

  useEffect(() => {
    mountedRef.current = true;
    init();
    return () => {
      mountedRef.current = false;
      replyFallbacks.clear();
      chatRequests.clear();
    };
  }, [init]);

  // 兜底重试：historyStatus 落在 error 时重试 init()，覆盖「先开前端后开后端」场景下 WS
  // connected 事件因某种原因未触发的情况。401 从不自动重试（重试不会让失效 token 自己变好，
  // 引导页会接管界面，见 authGate.ts）；其余错误按指数退避 + 抖动重试，上限 60s，
  // 429 响应带 retry_after 时优先遵守（cc-tasks/35 §2）。
  useEffect(() => {
    if (historyStatus.kind !== 'error') {
      historyRetryDelayRef.current = 5000;
      setHistoryRetryCountdown(null);
      return;
    }
    if (historyStatus.category === 'unauthorized') {
      setHistoryRetryCountdown(null);
      return;
    }
    const classified = classifyHttpError(historyStatus.detail);
    const nextDelay = classified.retryAfterSeconds !== null
      ? classified.retryAfterSeconds * 1000
      : Math.min(historyRetryDelayRef.current * 2, 60_000);
    historyRetryDelayRef.current = Math.min(nextDelay, 60_000);
    const jittered = Math.round(historyRetryDelayRef.current * (0.85 + Math.random() * 0.3));

    let remaining = Math.round(jittered / 1000);
    setHistoryRetryCountdown(remaining);
    const countdown = setInterval(() => {
      remaining -= 1;
      setHistoryRetryCountdown(Math.max(remaining, 0));
    }, 1000);
    const retryTimer = setTimeout(() => { void init(); }, jittered);
    return () => { clearInterval(countdown); clearTimeout(retryTimer); };
  }, [historyStatus, init]);

  // ── 滚顶懒加载 ───────────────────────────────────────────────────────────

  const loadMore = useCallback(async () => {
    if (initInFlightRef.current || isLoadingMoreRef.current || noMoreHistoryRef.current) return;

    const dates = availableDatesRef.current;
    const loaded = loadedDatesRef.current;
    if (loaded.length === 0 || dates.length === 0) return;

    const earliestLoaded = loaded[0];
    const earliestIdx = dates.indexOf(earliestLoaded);
    const targetIdx = earliestIdx + 1;

    if (targetIdx >= dates.length) {
      noMoreHistoryRef.current = true;
      setNoMoreHistory(true);
      setMessages(prev => {
        if (prev[0]?.role === 'no_more') return prev;
        return [{ id: newId(), role: 'no_more', text: '', time: 0 }, ...prev];
      });
      return;
    }

    const targetDate = dates[targetIdx];

    // 在 setIsLoadingMore(true) 之前读取高度：indicator 出现会增加高度，
    // 而 setMessages + setIsLoadingMore(false) 在 React 18 里合批 render，
    // RAF 触发时 indicator 已消失，所以 oldScrollHeight 必须在 indicator 出现前捕获。
    const scroll = scrollRef.current;
    const oldScrollHeight = scroll ? scroll.scrollHeight : 0;

    setLoadMoreError(null);
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);

    try {
      const day = await loadChatLogDay(targetDate);
      const newMsgs = entriesToMsgs(targetDate, day.entries, day.raw_fallback);

      loadedDatesRef.current = [targetDate, ...loaded];

      const insertMsgs: ChatMsg[] = [];
      insertMsgs.push(...newMsgs);
      insertMsgs.push(dividerMsg(earliestLoaded));

      const loadMoreAssistantCount = newMsgs.filter(m => m.role === 'assistant').length;
      console.log('[chat] appendSource: history-replay | phase: loadMore | date:', targetDate, '| assistantBubbles:', loadMoreAssistantCount);
      setMessages(prev => {
        // 移除顶部可能存在的 no_more 占位
        const withoutNoMore = prev[0]?.role === 'no_more' ? prev.slice(1) : prev;
        return [...insertMsgs, ...withoutNoMore];
      });

      // Register loadMore canonical turn IDs and hashes for WS cross-path dedup.
      const _histLmNow = Date.now();
      const historyIdsByTurn = new Map<string, string[]>();
      for (const _m of newMsgs) {
        if (_m.role === 'assistant') {
          if (_m.turnId) {
            const ids = historyIdsByTurn.get(_m.turnId) ?? [];
            ids.push(_m.id);
            historyIdsByTurn.set(_m.turnId, ids);
          }
          const _h = normalizeForDedup(_m.text);
          if (_h) {
            recentHistoryHashesRef.current.set(_h, _histLmNow);
            console.log('[chat] appendSource: history-replay-register | phase: loadMore | hash:', _h, '| textPreview:', _m.text.slice(0, 40));
          }
        }
      }
      historyIdsByTurn.forEach((ids, turnId) => {
        setBoundedMapEntry(historyLocalIdsByTurnRef.current, turnId, ids, MAX_WS_MSG_ID_MAPPINGS);
      });
      reconcileHistory();

      // 补偿滚动位置
      requestAnimationFrame(() => {
        if (scroll) {
          const newScrollHeight = scroll.scrollHeight;
          scroll.scrollTop = newScrollHeight - oldScrollHeight + scroll.scrollTop;
        }
      });

      // 检查是否到头了
      if (targetIdx >= dates.length - 1) {
        noMoreHistoryRef.current = true;
        setNoMoreHistory(true);
        setMessages(prev => {
          if (prev[0]?.role === 'no_more') return prev;
          return [{ id: 'history:no_more', role: 'no_more', text: '', time: 0 }, ...prev];
        });
      }
    } catch (err) {
      console.warn('[chat-log] loadMore 失败:', err);
      setLoadMoreError(classifyHistoryError(err).category);
    } finally {
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      if (mountedRef.current && historyRefreshPending.current) {
        historyRefreshPending.current = false;
        refreshHistory.current();
      }
    }
  }, []);

  const onScroll = useCallback(() => {
    const s = scrollRef.current;
    if (!s) return;
    stickToBottomRef.current = s.scrollHeight - s.scrollTop - s.clientHeight < 150;
    if (s.scrollTop < 200) {
      loadMore();
    }
  }, [loadMore]);

  // 消息不足以填满视口时自动补加载（防止内容太少无法触发滚动事件）
  useEffect(() => {
    if (noMoreHistoryRef.current || isLoadingMoreRef.current) return;
    const id = requestAnimationFrame(() => {
      const scroll = scrollRef.current;
      if (scroll && !noMoreHistoryRef.current && !isLoadingMoreRef.current &&
          scroll.scrollHeight <= scroll.clientHeight) {
        void loadMore();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [messages.length, loadMore]);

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

  // ── 分段消息 timers ───────────────────────────────────────────────────────

  const pendingSegmentTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    return () => {
      pendingSegmentTimersRef.current.forEach(clearTimeout);
      pendingSegmentTimersRef.current = [];
      retiredLocalIdsRef.current.clear();
    };
  }, []);

  const scheduleAssistantSegments = useCallback((fullText: string, wsMsgId?: string, preGeneratedIds?: string[], sticker?: StickerPayload, canonicalTurnId?: string, artifacts?: ChatArtifactPayload[]) => {
    const textParts = splitReply(fullText);
    if (textParts.length === 0 && !sticker && !artifacts?.length) return;
    const parts = textParts.length > 0 ? textParts : [''];
    const dedupContent = fullText || sticker?.data_url || artifacts?.[0]?.id || '';
    const contentHashRaw = dedupContent.slice(0, 32).replace(/\s+/g, ' ');
    const contentHashNormalized = normalizeForDedup(dedupContent);
    const appendSource = wsMsgId ? 'ws' : 'fallback';

    // Guard: if this wsMsgId was already processed (e.g. double channel_message), drop it.
    if (wsMsgId && hasRegisteredMessage(wsMsgIdToLocalIdsRef.current, wsMsgId)) {
      pendingSegmentsByMsgIdRef.current.delete(wsMsgId);
      console.warn('[chat] BUG-duplicate-scheduleAssistantSegments | msg_id:', wsMsgId, '| already processed — skipping to prevent double-render');
      return;
    }

    console.log('[chat] scheduleAssistantSegments | appendSource:', appendSource, '| msg_id:', wsMsgId ?? '(none)', '| partsCount:', textParts.length, '| contentHash:', contentHashRaw, '| normalizedHash:', contentHashNormalized, '| pendingWake:', replyFallbacks.has('wake'), '| pendingSend:', replyFallbacks.has('send'), '| timestamp:', Date.now());
    publishPetSnapshot({ thinking: false });

    const m = engine.get();
    const moodHue = MOOD_HUE[m.mood];
    const moodLabel = MOOD_LABEL_EN[m.mood];

    // Check for pending stripped content from message_segments that arrived first
    pruneStalePendingSegments(pendingSegmentsByMsgIdRef.current);
    const pending = wsMsgId ? pendingSegmentsByMsgIdRef.current.get(wsMsgId) : undefined;
    const strippedParts = pending ? splitReply(pending.content) : null;

    // Pre-generate ids so we can register them in the ref before setMessages resolves.
    // Caller may supply pre-generated IDs so they can record them in recentFallbacksRef
    // before the first setMessages call fires.
    const localIds = preGeneratedIds ?? parts.map(() => newId());

    if (wsMsgId) {
      setBoundedMapEntry(wsMsgIdToLocalIdsRef.current, wsMsgId, localIds, MAX_WS_MSG_ID_MAPPINGS);
      // Register WS content hash so fallback timers can detect this was already rendered.
      recentWSContentHashesRef.current.set(contentHashNormalized, Date.now());
      if (pending) pendingSegmentsByMsgIdRef.current.delete(wsMsgId);
    }

    const pushSeg = (idx: number) => {
      if (retiredLocalIdsRef.current.has(localIds[idx])) {
        retiredLocalIdsRef.current.delete(localIds[idx]);
        return;
      }
      const text = parts[idx];
      // Per-index mapping is only valid when both sides split into the same number
      // of paragraphs. On mismatch, fall back to the raw bubble text — the old
      // `?? strippedParts[0]` fallback rendered the FULL message into one bubble,
      // which displayed as duplicated text ("double-send").
      const segmentedContent = strippedParts && strippedParts.length === textParts.length
        ? strippedParts[idx]
        : undefined;
      console.log('[chat] pushSeg-append | appendSource:', appendSource, '| msg_id:', wsMsgId ?? '(none)', '| idx:', idx, '| id:', localIds[idx], '| partsTotal:', textParts.length, '| timestamp:', Date.now());
      setMessages(prev => [...prev, {
        id: localIds[idx],
        role: 'assistant' as const,
        text,
        moodHue,
        moodLabel,
        time: Date.now(),
        reasoningPending: idx === 0 && (wsMsgId ? chatRequests.owns(wsMsgId) : chatRequests.has()),
        wsMsgId: wsMsgId && idx === 0 ? wsMsgId : undefined,
        turnId: canonicalTurnId ?? (wsMsgId ? canonicalTurnsRef.current.get(wsMsgId) : undefined),
        segments: pending?.segments,
        segmentedContent,
        sticker: idx === 0 ? sticker : undefined,
        artifacts: idx === 0 ? artifacts : undefined,
        autoPlayTts: ttsEnabledRef.current && ttsAutoPlayRef.current.chat,
      }]);
    };

    pushSeg(0);

    let cumDelay = 0;
    for (let i = 1; i < parts.length; i++) {
      cumDelay += 100 + Math.random() * 900;
      const segIdx = i;
      const timer = setTimeout(() => {
        pushSeg(segIdx);
        pendingSegmentTimersRef.current = pendingSegmentTimersRef.current.filter(t => t !== timer);
        if (!pendingSegmentTimersRef.current.length) retiredLocalIdsRef.current.clear();
      }, cumDelay);
      pendingSegmentTimersRef.current.push(timer);
    }
  }, [engine]);
  scheduleAssistantSegmentsRef.current = scheduleAssistantSegments;

  // Replace an in-flight streaming bubble with the canonical content, split into
  // one bubble per paragraph (\n+). This converges the streaming path onto the
  // same final layout as scheduleAssistantSegments / the non-streaming trigger
  // path — fixing the "multi-paragraph reply collapses into one bubble" bug.
  // The first part reuses the existing streaming bubble; the rest are inserted
  // immediately after it, preserving order. All resulting localIds are registered
  // under msgId so a (possibly already-parked) message_segments envelope can map
  // per-index.
  const replaceStreamingBubbleWithParts = useCallback((
    msgId: string | undefined,
    content: string,
    normalizedHash: string,
    artifacts?: ChatArtifactPayload[],
  ): void => {
    const liveIds = (msgId ? streamingLocalIdRef.current.get(msgId) : undefined) ?? [];
    if (liveIds.length === 0) return;

    if (msgId) {
      streamingLocalIdRef.current.delete(msgId);
      streamingTextRef.current.delete(msgId);
    }
    recentWSContentHashesRef.current.set(normalizedHash, Date.now());

    const textParts = splitReply(content);
    // Canonical empty after scrub → drop all live bubbles, unless this turn
    // still has a live sidecar (sticker/artifacts) that must remain visible.
    if (textParts.length === 0 && !artifacts?.length) {
      setMessages(prev => prev.filter(m => !liveIds.includes(m.id)));
      console.log('[chat] stream-replace-empty | msg_id:', msgId ?? '(none)', '| liveBubbles:', liveIds.length);
      return;
    }
    const parts = textParts.length > 0 ? textParts : [''];

    // Reuse the live bubble ids in order; the canonical split may have a
    // different paragraph count than what streamed (scrub can merge/strip),
    // so add new ids when longer and drop surplus when shorter — reused ids
    // keep their React identity (no remount flash).
    const localIds = parts.map((_, i) => liveIds[i] ?? newId());
    if (msgId) setBoundedMapEntry(wsMsgIdToLocalIdsRef.current, msgId, localIds, MAX_WS_MSG_ID_MAPPINGS);

    // message_segments may have arrived first; per-index mapping is valid only
    // when both sides split into the same number of paragraphs.
    const pending = msgId ? pendingSegmentsByMsgIdRef.current.get(msgId) : undefined;
    const strippedParts = pending ? splitReply(pending.content) : null;
    const segMatch = !!(strippedParts && strippedParts.length === parts.length);
    if (pending && msgId) pendingSegmentsByMsgIdRef.current.delete(msgId);

    setMessages(prev => {
      const anchorIdx = prev.findIndex(m => m.id === liveIds[0]);
      if (anchorIdx === -1) return prev;
      const base = prev[anchorIdx];
      const liveById = new Map(prev.filter(m => liveIds.includes(m.id)).map(m => [m.id, m] as const));
      const rebuilt: ChatMsg[] = parts.map((text, i) => {
        const reuse = liveById.get(localIds[i]) ?? base;
        return {
          ...reuse,
          id: localIds[i],
          text,
          isStreaming: false,
          streamingDone: false,
          wsMsgId: msgId && i === 0 ? msgId : undefined,
          turnId: msgId ? canonicalTurnsRef.current.get(msgId) : undefined,
          segments: segMatch ? pending!.segments : liveById.get(localIds[i])?.segments,
          segmentedContent: segMatch ? strippedParts![i] : undefined,
          autoPlayTts: ttsEnabledRef.current && ttsAutoPlayRef.current.chat,
          artifacts: i === 0 ? artifacts : undefined,
        };
      });
      // Remove all old live bubbles, then splice the rebuilt run back in at the
      // anchor's original position (robust to non-contiguous layouts).
      const withoutLive = prev.filter(m => !liveIds.includes(m.id));
      const insertAt = prev.slice(0, anchorIdx).filter(m => !liveIds.includes(m.id)).length;
      return [...withoutLive.slice(0, insertAt), ...rebuilt, ...withoutLive.slice(insertAt)];
    });
    console.log('[chat] stream-replace-split | msg_id:', msgId ?? '(none)', '| liveBubbles:', liveIds.length, '| finalParts:', parts.length, '| segMatch:', segMatch);
  }, []);

  replaceStreamRef.current = replaceStreamingBubbleWithParts;

  useEffect(() => {
    publishPetSnapshot({ thinking: loading || wakeLoading });
  }, [loading, wakeLoading]);

  // ── 吸底滚动保持（Phase C.2）────────────────────────────────────────────
  // stickToBottom tracks whether the user was at/near the bottom *before* a
  // refresh swapped the list. A refresh may keep or even shrink the message
  // count, so the old `cur > prev` gate dropped freshly sent bubbles out of
  // view; the layout effect below re-pins to the bottom whenever the user
  // was already there, regardless of how the length changed.
  const stickToBottomRef = useRef(true);
  useLayoutEffect(() => {
    const s = scrollRef.current;
    if (!s || !stickToBottomRef.current) return;
    s.scrollTop = s.scrollHeight;
  }, [messages, typing]);

  // ── wantToSpeak → typing 闪现 ────────────────────────────────────────────

  useEffect(() => {
    if (state.wantToSpeak) {
      setTyping(true);
      const t = setTimeout(() => setTyping(false), 2800);
      return () => clearTimeout(t);
    }
  }, [state.wantToSpeak]);

  // ── WS 连接 + channel_message / message_segments 订阅 ────────────────────

  useEffect(() => {
    let mounted = true;
    getClientConfig().then(cfg => {
      if (mounted) wsClient.connect(cfg.websocketBase);
    });

    // 先开前端后开后端：历史加载在 WS 就绪前失败后，一旦后端真的活了（WS connected）
    // 就重拉一次历史，而不是永远停在 error 空白页。
    const unsubWsState = wsClient.on('state', (connState) => {
      if (connState === 'disconnected') {
        const scope = receiptScope.current;
        if (scope) {
          for (const id of pendingChatIds(localStorage, scope.journal)) {
            if (chatRequests.has(id)) receiptPolling.current?.observe(id);
          }
        }
      }
      if (connState === 'connected' && (historyStatusRef.current.kind === 'error' || recoveryIdentities.current.size > 0)) {
        void init(historyStatusRef.current.kind !== 'error');
      }
    });

    const processRealityChannelMessage = (message: RealityChannelMessage) => {
      if(message.request_id && settledStoppedRequests.current.has(message.request_id))return;
      if (!isSingleRealityMessage(message, getActiveCharacterInfo().id)) return;
      const { content, msg_id, source, sticker } = message;
      // Phase A: WS now carries the canonical turn_id. Bind it immediately so
      // every downstream path (stream replace, segments, dedup) sees the turn
      // without waiting for an HTTP response to fill it in.
      const wsTurnId = typeof message.turn_id === 'string' && message.turn_id ? message.turn_id : undefined;
      if (wsTurnId) setBoundedMapEntry(canonicalTurnsRef.current, msg_id, wsTurnId, MAX_WS_MSG_ID_MAPPINGS);
      if (typeof content === 'string' && safeChatPrefix(content) !== content) return;
      const artifacts = normalizeChatArtifacts(message.artifacts);
      if (!content.trim() && !sticker && !artifacts?.length) return;
      // Defense: only consume reality messages (source field added P0; old server = no source = reality).
      if (source && source !== 'reality') return;
      pruneStalePendingSegments(pendingSegmentsByMsgIdRef.current);

      let duplicateDropped = false;
      const normalizedHash = normalizeForDedup(content || sticker?.data_url || artifacts?.[0]?.id || '');

      for (const settled of replyFallbacks.canonical(msg_id, normalizedHash, message.request_id)) {
        duplicateDropped = true;
        if (settled.source === 'wake') setWakeLoading(false);
        else if (settled.payload.token) chatRequests.settle(settled.payload.token);
      }
      chatRequests.canonical(msg_id);
      const requestId = requestForCanonicalReply(msg_id, message.request_id, recoveryIdentities.current);
      if (requestId) {
        setBoundedMapEntry(canonicalRequests.current, requestId, msg_id, MAX_WS_MSG_ID_MAPPINGS);
        updateDelivery(requestId, 'completed', 'rendered', {
          msg_id, turn_id: canonicalTurnsRef.current.get(msg_id),
        });
        chatRequests.release(requestId);
        streamByRequest.current.delete(requestId);
      }

      // Check if a fallback was already rendered (timer fired before WS arrived).
      // In that case, wire the fallback bubble IDs to this msg_id and return early —
      // message_segments will then update those bubbles' segmentedContent in place.
      recentFallbacksRef.current = pruneRenderedFallbacks(recentFallbacksRef.current);
      const matchedFallback = findRenderedFallback(
        recentFallbacksRef.current,
        msg_id,
        normalizedHash,
      );
      if (matchedFallback) {
        recentFallbacksRef.current = recentFallbacksRef.current.filter(r => r !== matchedFallback);
        // Wire fallback bubble IDs to this msg_id so message_segments can update segmentedContent
        setBoundedMapEntry(wsMsgIdToLocalIdsRef.current, msg_id, matchedFallback.renderedMsgIds, MAX_WS_MSG_ID_MAPPINGS);
        if (wsTurnId) {
          setBoundedMapEntry(historyLocalIdsByTurnRef.current, wsTurnId, [...matchedFallback.renderedMsgIds], MAX_WS_MSG_ID_MAPPINGS);
          setMessages(prev => prev.map(m => matchedFallback.renderedMsgIds.includes(m.id) && !m.turnId ? { ...m, turnId: wsTurnId } : m));
        }
        // Apply pending message_segments immediately if they already arrived before channel_message
        const pending = pendingSegmentsByMsgIdRef.current.get(msg_id);
        if (pending) {
          pendingSegmentsByMsgIdRef.current.delete(msg_id);
          const strippedParts = splitReply(pending.content);
          // Only map per-index when paragraph counts match; otherwise keep raw text.
          // `?? strippedParts[0]` on mismatch duplicated the full message into bubbles.
          const countsMatch = strippedParts.length === matchedFallback.renderedMsgIds.length;
          setMessages(prev => prev.map(m => {
            const idx = matchedFallback.renderedMsgIds.indexOf(m.id);
            if (idx === -1) return m;
            return { ...m, segments: pending.segments, segmentedContent: countsMatch ? strippedParts[idx] : undefined };
          }));
        }
        console.log('[chat] appendSource: late-ws-replace | msg_id:', msg_id, '| replacedFallback: true | sourceKind:', matchedFallback.sourceKind, '| normalizedHash:', normalizedHash, '| renderedMsgIds:', matchedFallback.renderedMsgIds, '| pendingSegmentsApplied:', !!pending, '| pendingWake: false | pendingSend: false | duplicateDropped: false');
        return;
      }

      const contentHashRaw = content.length > 0 ? content.slice(0, 32).replace(/\s+/g, ' ') : '(empty)';
      const partsCount = content.split(/\n+/).filter(s => s.trim().length > 0).length;

      // History dedup: canonical turn_id/msg_id is registered during chat-log replay.
      // Content hash remains a short-lived fallback for legacy entries without turn_id.
      const _wsNow = Date.now();
      recentHistoryHashesRef.current.forEach((ts, h) => { if (_wsNow - ts > 30_000) recentHistoryHashesRef.current.delete(h); });
      if (matchesHistoryReplay(canonicalTurnsRef.current.get(msg_id), historyLocalIdsByTurnRef.current,
        !message.request_id && !requestId && recentHistoryHashesRef.current.has(normalizedHash))) {
        pendingSegmentsByMsgIdRef.current.delete(msg_id);
        console.log('[chat] appendSource: history-ws-dedup | msg_id:', msg_id, '| normalizedHash:', normalizedHash, '| textPreview:', content.slice(0, 40));
        return;
      }

      console.log('[chat] appendSource: ws | msg_id:', msg_id, '| source:', source ?? 'reality', '| contentHash:', contentHashRaw, '| partsCount:', partsCount, '| normalizedHash:', normalizedHash, '| duplicateDropped:', duplicateDropped, '| replacedFallback: false');

      // 流式气泡替换：canonical channel_message 到达时用干净版替换临时气泡。
      // 注意：必须在 scheduleAssistantSegments 之前处理，否则 wsMsgIdToLocalIdsRef 里
      // 已存的 msg_id 会触发 duplicate-skip guard 而跳过渲染。
      if (streamingLocalIdRef.current.has(msg_id)) {
        chatRequests.streamVisible(msg_id);
        chatRequests.canonical(msg_id);
        // Reconcile the live streamed bubbles with the canonical (scrubbed)
        // split. Also maps any already-parked message_segments per-index.
        replaceStreamingBubbleWithParts(msg_id, content, normalizedHash, artifacts);
        if (wsTurnId) {
          const ids = wsMsgIdToLocalIdsRef.current.get(msg_id);
          if (ids?.length) setBoundedMapEntry(historyLocalIdsByTurnRef.current, wsTurnId, [...ids], MAX_WS_MSG_ID_MAPPINGS);
        }
        console.log('[chat] appendSource: stream-replace | msg_id:', msg_id, '| contentHash:', contentHashRaw);
        return;
      }

      scheduleAssistantSegments(content, msg_id, undefined, sticker, wsTurnId, artifacts);
      if (wsTurnId) {
        const ids = wsMsgIdToLocalIdsRef.current.get(msg_id);
        if (ids?.length) setBoundedMapEntry(historyLocalIdsByTurnRef.current, wsTurnId, [...ids], MAX_WS_MSG_ID_MAPPINGS);
      }
    };

    processRealityChannelMessageRef.current = processRealityChannelMessage;

    const unsubMsg = wsClient.on('channel_message', (message) => {
      if (!isSingleRealityMessage(message, getActiveCharacterInfo().id)) return;
      if (dreamActiveRef.current) {
        parkRealityMessage(message);
        console.log('[chat] appendSource: dream-parked | msg_id:', message.msg_id, '| parkedCount:', parkedRealityMessagesRef.current.size);
        return;
      }
      processRealityChannelMessage(message);
      void notifyOnMessage(message.msg_id, getActiveCharacterName(), message.content);
    });

    const unsubSegs = wsClient.on('message_segments', (message) => {
      if (!isSingleRealityMessage(message, getActiveCharacterInfo().id)) return;
      const { content, segments, msg_id, source } = message;
      if (safeChatPrefix(content) !== content || segments.some(segment => safeChatPrefix(segment.text) !== segment.text)) return;
      // Defense: only consume reality segments.
      if (source && source !== 'reality') return;
      const parkedMessage = parkedRealityMessagesRef.current.get(msg_id);
      if (dreamActiveRef.current || parkedMessage) {
        if (parkedMessage) {
          parkedRealityMessagesRef.current.delete(msg_id);
          parkedRealityMessagesRef.current.set(msg_id, {
            ...parkedMessage,
            pendingSegments: { content, segments, receivedAt: Date.now() },
          });
        } else {
          parkPendingSegments(msg_id, { content, segments, receivedAt: Date.now() });
        }
        console.log('[chat] appendSource: dream-segments-parked | msg_id:', msg_id, '| parkedWithChannel:', !!parkedMessage);
        return;
      }
      // Invariant: message_segments MUST NEVER append new assistant bubbles.
      // It only updates segmentedContent of existing bubbles via .map().
      const localIds = wsMsgIdToLocalIdsRef.current.get(msg_id);
      if (localIds && localIds.length > 0) {
        pendingSegmentsByMsgIdRef.current.delete(msg_id);
        // Bubbles already exist — update their segmentedContent in place.
        // channel_message msg_id matches: this is the expected path.
        const strippedParts = splitReply(content);
        const segContentHash = content.length > 0 ? content.slice(0, 32).replace(/\s+/g, ' ') : '(empty)';
        console.log('[chat] appendSource: segments-update | msg_id:', msg_id, '| localIdsCount:', localIds.length, '| contentHash:', segContentHash, '| partsCount:', strippedParts.length, '| timestamp:', Date.now());
        if (strippedParts.length !== localIds.length) {
          // Paragraph-count mismatch between message_segments content and the bubbles
          // created from channel_message. Per-index mapping would be wrong, and the old
          // `?? strippedParts[0]` fallback wrote the FULL segments content into bubble #0
          // (later bubbles kept their raw paragraph) — rendering duplicated text that
          // looked like a double-send. Keep raw bubble text; attach segments only.
          console.warn('[chat] segments-count-mismatch | msg_id:', msg_id, '| strippedParts:', strippedParts.length, '| localIds:', localIds.length, '| skipping segmentedContent overwrite');
          setMessages(prev => prev.map(m => (localIds.includes(m.id) ? { ...m, segments } : m)));
          return;
        }
        setMessages(prev => prev.map(m => {
          const idx = localIds.indexOf(m.id);
          if (idx === -1) return m;
          return {
            ...m,
            segments,
            segmentedContent: strippedParts[idx],
          };
        }));
      } else {
        // channel_message hasn't arrived yet — park segments; apply when channel_message arrives.
        // Parking MUST NOT create new bubbles; data is stored only.
        const strippedParts = splitReply(content);
        const segContentHash = content.length > 0 ? content.slice(0, 32).replace(/\s+/g, ' ') : '(empty)';
        console.log('[chat] appendSource: segments-parked | msg_id:', msg_id, '| contentHash:', segContentHash, '| partsCount:', strippedParts.length, '| timestamp:', Date.now());
        parkPendingSegments(msg_id, { content, segments, receivedAt: Date.now() });
      }
    });

    // ── 流式事件订阅 ─────────────────────────────────────────────────────────

    const unsubStreamStart = wsClient.on('message_stream_start', (message) => {
      if(message.request_id && settledStoppedRequests.current.has(message.request_id))return;
      if (!isSingleRealityStream(message, getActiveCharacterInfo().id)) return;
      const { msg_id } = message;
      if (dreamActiveRef.current) return;
      if (message.request_id) {
        updateDelivery(message.request_id, 'processing');
        setBoundedMapEntry(streamByRequest.current, message.request_id, msg_id, MAX_WS_MSG_ID_MAPPINGS);
      }
      if (streamingLocalIdRef.current.has(msg_id) || wsMsgIdToLocalIdsRef.current.has(msg_id)) return;
      // Keep the waiting indicator until the first visible paragraph arrives.
      chatRequests.streamStart(msg_id);
      const firstId = newId();
      streamingLocalIdRef.current.set(msg_id, [firstId]);
      streamingTextRef.current.set(msg_id, '');
      const m = engine.get();
      setMessages(prev => [...prev, {
        id: firstId,
        role: 'assistant' as const,
        text: '',
        moodHue: MOOD_HUE[m.mood],
        moodLabel: MOOD_LABEL_EN[m.mood],
        time: Date.now(),
        wsMsgId: msg_id,
        reasoningPending: chatRequests.owns(msg_id) || chatRequests.has(),
        isStreaming: true,
        streamingDone: false,
      }]);
      console.log('[chat] stream-start | msg_id:', msg_id, '| localId:', firstId);
    });

    const unsubStreamDelta = wsClient.on('message_stream_delta', ({ msg_id, delta }) => {
      const ids = streamingLocalIdRef.current.get(msg_id);
      if (!ids) return;
      // Accumulate raw text and re-derive paragraph bubbles live: as soon as a
      // \n boundary completes a paragraph, a new bubble appears mid-stream
      // (instead of one bubble that splits all at once on stream-end).
      const acc = (streamingTextRef.current.get(msg_id) ?? '') + delta;
      streamingTextRef.current.set(msg_id, acc);
      const parts = splitReply(safeChatPrefix(acc, true));
      if (parts.length > 0) chatRequests.streamVisible(msg_id);
      const effParts = parts.length === 0 ? [''] : parts;
      while (ids.length < effParts.length) ids.push(newId());
      streamingLocalIdRef.current.set(msg_id, ids);
      const lastIdx = effParts.length - 1;
      const m = engine.get();
      setMessages(prev => {
        const present = new Set(prev.map(x => x.id));
        // Update text + cursor flag of already-rendered live bubbles. Only the
        // last bubble keeps the blinking cursor (streamingDone=false).
        let next = prev.map(item => {
          const i = ids.indexOf(item.id);
          if (i === -1 || i >= effParts.length) return item;
          return { ...item, text: effParts[i], isStreaming: true, streamingDone: i !== lastIdx };
        });
        // Append newly-needed bubbles after the last present live bubble.
        const missing = ids.slice(0, effParts.length).filter(id => !present.has(id));
        if (missing.length) {
          const lastPresent = [...ids.slice(0, effParts.length)].reverse().find(id => present.has(id));
          const insertAt = lastPresent ? next.findIndex(x => x.id === lastPresent) + 1 : next.length;
          const added: ChatMsg[] = missing.map(id => {
            const i = ids.indexOf(id);
            return {
              id,
              role: 'assistant' as const,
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

    const unsubStreamEnd = wsClient.on('message_stream_end', ({ msg_id }) => {
      // 流结束：关闭所有气泡的打字光标，等待 canonical channel_message 替换
      chatRequests.streamEnd(msg_id);
      const ids = streamingLocalIdRef.current.get(msg_id);
      if (!ids) return;
      setMessages(prev => prev.map(m => ids.includes(m.id) ? { ...m, streamingDone: true } : m));
      void notifyOnMessage(msg_id, getActiveCharacterName(), streamingTextRef.current.get(msg_id) ?? '');
      console.log('[chat] stream-end | msg_id:', msg_id, '| bubbles:', ids.length);
    });

    return () => {
      mounted = false;
      unsubWsState();
      unsubMsg();
      unsubSegs();
      unsubStreamStart();
      unsubStreamDelta();
      unsubStreamEnd();
      if (processRealityChannelMessageRef.current === processRealityChannelMessage) {
        processRealityChannelMessageRef.current = null;
      }
    };
  }, [engine, init, parkPendingSegments, parkRealityMessage, scheduleAssistantSegments, updateDelivery]);

  useEffect(() => {
    if (dreamActive) return;
    const processRealityChannelMessage = processRealityChannelMessageRef.current;
    if (!processRealityChannelMessage || parkedRealityMessagesRef.current.size === 0) return;

    const parkedMessages = Array.from(parkedRealityMessagesRef.current.values());
    parkedRealityMessagesRef.current.clear();
    parkedMessages.forEach(message => {
      if (message.pendingSegments) {
        setBoundedMapEntry(
          pendingSegmentsByMsgIdRef.current,
          message.msg_id,
          { ...message.pendingSegments, receivedAt: Date.now() },
          MAX_PARKED_REALITY_MESSAGES,
        );
      }
      processRealityChannelMessage(message);
      // The normal render path consumes segments synchronously. Any remainder belongs
      // to a message that another dedup path intentionally skipped.
      pendingSegmentsByMsgIdRef.current.delete(message.msg_id);
    });
    console.log('[chat] appendSource: dream-flush | flushedCount:', parkedMessages.length);
  }, [dreamActive]);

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
      {designRegion('chat.transcript', <div
        ref={scrollRef}
        data-chat-region="transcript"
        onScroll={onScroll}
        style={{ gridArea: 'transcript', minHeight: 0, overflowY: 'auto', padding: '8px 28px 12px', background: avatars.chatBackground?.dataUrl ? 'transparent' : 'var(--paper)', ...(isHud ? { borderLeft: '1px solid var(--paper-edge)' } : {}) }}
      >
        {/* 初始加载中占位 */}
        {historyStatus.kind === 'loading' && messages.length === 0 && (
          <div style={{ textAlign: 'center', padding: '60px 0 20px' }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>正在加载历史记录…</span>
          </div>
        )}

        {/* 初始加载失败占位：先开前端后开后端时不留纯空白，后端起来后（WS connected / 5s 轮询）自动重拉 */}
        {historyStatus.kind === 'error' && messages.length === 0 && (
          <div style={{ textAlign: 'center', padding: '60px 0 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>
              {t(historyStatus.category === 'network'
                ? 'chat.history.waiting.network'
                : historyStatus.category === 'unauthorized'
                  ? 'chat.history.waiting.unauthorized'
                  : 'chat.history.waiting.invalid')}
            </span>
            {historyRetryCountdown !== null && (
              <span className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-4)', letterSpacing: 0.6 }}>
                {t('connection.error.rateLimitedTemplate').replace('{n}', String(historyRetryCountdown))}
              </span>
            )}
            <button
              onClick={() => void init()}
              style={{
                fontSize: chatThemeFontSize(10), padding: '4px 12px', borderRadius: 'var(--radius-xs)', cursor: 'pointer',
                background: 'transparent', border: '1px solid var(--paper-edge)',
                color: 'var(--ink-3)', fontFamily: 'inherit',
              }}>
              重试
            </button>
          </div>
        )}

        {/* 顶部加载中提示 */}
        {isLoadingMore && (
          <div style={{ textAlign: 'center', padding: '10px 0' }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>正在加载更早的对话…</span>
          </div>
        )}

        {/* loadMore 错误提示 */}
        {loadMoreError && !isLoadingMore && (
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'oklch(0.52 0.14 20)', letterSpacing: 0.8 }}>
              {loadMoreError === 'network' ? '网络错误，历史未能继续加载' : loadMoreError === 'unauthorized' ? '401 · 无权读取历史' : '历史格式异常，已跳过'}
            </span>
          </div>
        )}

        {messages.filter(m => (!m.isStreaming || m.text.trim()) && (toolActivityVisible || (!m.toolActivities && !m.narration))).map((m: ChatMsg) => (
          <div key={m.id} className={m.role === 'user' || m.role === 'assistant' ? 'msg-enter' : undefined}>
            {reasoningVisible && reasoningStarts.has(m.id) && <TurnReasoningPanel turnId={m.turnId} pending={Boolean(m.wsMsgId && !m.turnId) || Boolean(m.isStreaming && !m.streamingDone)} cache={reasoningCache} />}
            {m.toolActivities ? <ToolActivityChain items={m.toolActivities} /> : <Bubble
              msg={m}
              chatOpacity={chatOpacity}
              currentHue={currentHue}
              herDataUrl={herDataUrl}
              youDataUrl={youDataUrl}
              youVisible={youVisible}
              assistantFontSize={fontSizes.assistant}
              userFontSize={fontSizes.user}
              showEmotionAccent={showEmotionAccent} showEmotionLabel={showEmotionLabel} ttsEnabled={ttsEnabled}
              onBubbleContextMenu={onBubbleContextMenu}
              onDownloadArtifact={onDownloadArtifact}
              onPreviewArtifact={onPreviewArtifact}
            />}
            {canResendChat(m.delivery) && m.retryDraft && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -5, marginBottom: 8 }}>
              <button type="button"
                aria-label={t(m.quotaExhausted ? 'chat.send.quotaRetry' : m.delivery === 'unknown' || m.delivery === 'interrupted_unknown' ? 'chat.send.noReplyRetry' : 'chat.send.failedRetry')}
                title={t(m.quotaExhausted ? 'chat.send.quotaRetry' : m.delivery === 'unknown' || m.delivery === 'interrupted_unknown' ? 'chat.send.noReplyRetry' : 'chat.send.failedRetry')}
                disabled={preparing || chatRequests.has(m.id)} onClick={() => void send(m)}
                style={{ width: 24, height: 24, padding: 0, border: 'none', borderRadius: '50%', background: 'transparent', color: '#dc4444', fontSize: 18, fontWeight: 700, cursor: 'pointer' }}>
                <span aria-hidden="true">❗</span>
              </button>
            </div>}
          </div>
        ))}

        {(typing || loading || wakeLoading) && (
          <div style={{ display: 'flex', gap: 10, padding: '8px 0', alignItems: 'flex-start' }}>
            <div style={{ paddingTop: 6 }}>
              <BreathingAvatar engine={engine} hue={currentHue} size={36} dataUrl={herDataUrl} />
            </div>
            <div style={{
              padding: '12px 16px', borderRadius: '2px 6px 6px 2px',
              background: 'var(--paper-2)',
              borderLeft: showEmotionAccent ? `3px solid oklch(0.55 0.13 ${currentHue})` : '1px solid var(--paper-edge)',
              borderTop: '1px solid var(--paper-edge)',
              borderRight: '1px solid var(--paper-edge)',
              borderBottom: '1px solid var(--paper-edge)',
            }}>
              <TypingDots color="var(--ink-3)" />
            </div>
          </div>
        )}
        {artifactNotice && (
          <div role="alert" className="mono" style={{ textAlign: 'center', padding: '8px 0', fontSize: chatThemeFontSize(10), color: 'oklch(0.52 0.14 20)' }}>
            {artifactNotice}
          </div>
        )}
      </div>)}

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
      {designRegion('chat.composer', <div data-chat-region="composer" style={{ gridArea: 'composer', position: 'relative', minWidth: 0, padding: 18, borderTop: isSideComposer ? 'none' : '1px solid var(--paper-edge)', borderLeft: isSideComposer ? '1px solid var(--paper-edge)' : 'none', background: avatars.chatBackground?.dataUrl ? 'oklch(from var(--paper-2) l c h / 0.85)' : 'var(--paper-2)', ...(isSideComposer ? { overflowY: 'auto' } : {}), ...(isHud ? { borderRight: '1px solid var(--paper-edge)' } : {}) }}>
        <ConversationControls stopButtonMount={stopButtonMount} archiveRequest={archiveRequest} pendingRequests={messages.filter(item=>item.delivery==='sending' || item.delivery==='processing').map(item=>item.id)}
          deleteTurn={deleteTurn} clearDelete={()=>setDeleteTurn(undefined)} onRefresh={()=>{controlRereadDates.current=true;refreshHistory.current();}}
          onStopped={requestId=>{retireStoppedRequest(requestId);refreshHistory.current();}}
          onSnapshot={(snapshot: ConversationState)=>{
            for(const request of snapshot.withdrawn_requests ?? []) {retireStoppedRequest(request);deletedLocalIds.current.add(request);}
            for(const item of snapshot.recent_terminal ?? []) retireStoppedRequest(item.request_id);
            hiddenTurns.current=new Set(snapshot.visibility.filter(item=>item.hidden).map(item=>item.turn_id));
            rawSetMessages(previous=>{
              for (const item of previous) if (item.turnId && hiddenTurns.current.has(item.turnId)) {deletedLocalIds.current.add(item.id);if(item.wsMsgId)deletedLocalIds.current.add(item.wsMsgId);}
              return visibleConversationMessages(previous,hiddenTurns.current,deletedLocalIds.current);
            });
          }} />
        {(attachments.length > 0 || preparing || draftError) && <div className="chat-attachment-tray" aria-label={t('chat.attachments.pending')}>
          {attachments.map(item => <div key={item.id} className="chat-attachment-card">
            {item.preview ? <img src={item.preview} alt={item.filename} /> : <Icon name="attach" size={24} />}
            {!item.preview && <span title={item.filename}>{item.filename}</span>}
            <button onClick={() => setAttachments(current => current.filter(draft => draft.id !== item.id))} aria-label={t('chat.attachments.remove')} title={t('chat.attachments.remove')}>×</button>
          </div>)}
          {preparing && <span role="status">{t('common.loading')}</span>}
          {draftError && <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
            <span style={{ flex: 1, minWidth: 0 }}>{draftError}</span>
            <button type="button" onClick={() => setDraftError(null)} aria-label={t('chat.attachments.dismiss')} title={t('chat.attachments.dismiss')}
              style={{ flexShrink: 0, border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: '4px 8px', fontSize: 20 }}>×</button>
          </div>}
        </div>}
        {replyTarget && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '8px 12px', marginBottom: 10,
            background: 'var(--paper)', border: '1px solid var(--paper-edge)',
            borderLeft: `3px solid oklch(0.55 0.13 ${currentHue})`,
            borderRadius: 'var(--radius-sm)',
          }}>
            <div style={{
              flex: 1, minWidth: 0,
              fontSize: chatThemeFontSize(11.5), color: 'var(--ink-3)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {truncateForPreview(replyTarget.text)}
            </div>
            <button onClick={() => setReplyTarget(null)} title={t('chat.replyPreview.cancel')} aria-label={t('chat.replyPreview.cancel')} style={{
              background: 'transparent', border: 'none', cursor: 'pointer',
              color: 'var(--ink-3)', fontSize: 16, lineHeight: 1, padding: 4, flexShrink: 0,
            }}>
              ×
            </button>
          </div>
        )}
        {showAttachMenu && (
          <div style={{
            position: 'absolute', bottom: '100%', left: 18, marginBottom: 8,
            background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-md)',
            padding: 6, minWidth: 200,
            boxShadow: '0 12px 32px oklch(0.30 0.04 60 / 0.20)', zIndex: 10,
          }}>
            {([
              ['attach', '附加文件',   'PDF · Word · Excel · CSV · PPT · 文本',       'doc'],
              ['attach', '插入图片',    '.png .jpg .gif .webp', 'img'],
              ['video',  '视频通话',   '进入她的空间',           'room'],
            ] as [string, string, string, string][]).map(([icon, label, sub, action]) => (
              <button key={label} onClick={
                action === 'doc'  ? onClickAttach :
                action === 'img'  ? onClickImage :
                action === 'room' ? () => { setShowAttachMenu(false); onOpenRoom?.(); } :
                () => setShowAttachMenu(false)
              } style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%',
                padding: '8px 10px', background: 'transparent', border: 'none', cursor: 'pointer',
                color: 'var(--ink)', textAlign: 'left', borderRadius: 'var(--radius-sm)', fontFamily: 'inherit',
              }}
                onMouseEnter={e => (e.currentTarget as any).style.background = 'var(--paper-3)'}
                onMouseLeave={e => (e.currentTarget as any).style.background = 'transparent'}>
                <Icon name={icon} size={16} />
                <div>
                  <div style={{ fontSize: chatThemeFontSize(12.5), fontWeight: 500 }}>{label}</div>
                  <div className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-3)', letterSpacing: 0.8 }}>{sub}</div>
                </div>
              </button>
            ))}
          </div>
        )}
        <div className={`chat-composer-row${compactLayout ? ' chat-composer-row--compact' : ''}`} style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <button onClick={() => void handleMicClick()} title={voice.isRecording ? '点击停止录音' : '语音输入 (Alt+1)'} aria-label={voice.isRecording ? '点击停止录音' : '语音输入 (Alt+1)'} style={{
            width: 44, height: 44, borderRadius: 'var(--radius-md)',
            background: voice.isRecording ? 'oklch(0.55 0.18 25)' : 'var(--paper)',
            color: voice.isRecording ? '#fff' : 'var(--ink)',
            border: '1px solid var(--paper-edge)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', transition: 'all 0.15s',
            animation: voice.isRecording ? 'mic-pulse 1.2s ease-in-out infinite' : 'none',
          }}>
            <Icon name="mic" size={18} />
          </button>
          <button onClick={() => setShowAttachMenu(s => !s)} title="更多操作" aria-label="更多操作" style={{
            width: 44, height: 44, borderRadius: 'var(--radius-md)',
            background: showAttachMenu ? 'var(--ink)' : 'var(--paper)',
            color: showAttachMenu ? 'var(--paper)' : 'var(--ink)',
            border: '1px solid var(--paper-edge)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', transition: 'all 0.15s',
          }}>
            <Icon name="plus" size={18} />
          </button>
          <textarea
            value={input}
            onChange={e => onInputChange(e.target.value)}
            onPaste={e => {
              const files = Array.from(e.clipboardData.files);
              if (files.length) { e.preventDefault(); void pasteAttachments(files); }
            }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            placeholder="写点什么…"
            rows={1}
            style={{
              flex: 1, resize: 'none', width: '100%', minWidth: 0,
              padding: '11px 14px', borderRadius: 'var(--radius-md)',
              background: 'var(--paper)', border: '1px solid var(--paper-edge)',
              color: 'var(--ink)', fontSize: chatFontSize, fontFamily: 'var(--font-serif)',
              outline: 'none', minHeight: 44, maxHeight: 120, lineHeight: 1.5,
            }}
          />
          <span ref={setStopButtonMount} style={{display:'contents'}} />
          <button onClick={() => void send()} disabled={preparing || (!input.trim() && !attachments.length)} style={{
            height: 44, padding: '0 18px', borderRadius: 'var(--radius-md)',
            background: 'var(--accent)', color: 'var(--paper)',
            border: 'none', fontWeight: 600, cursor: 'pointer',
            fontFamily: 'inherit', fontSize: chatThemeFontSize(13),
            display: 'flex', alignItems: 'center', gap: 6, letterSpacing: 0.5,
          }}>
            <Icon name="send" size={15} /> 寄出
          </button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
          {state.wantToSpeak && (
            <span className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: `oklch(0.45 0.12 ${currentHue})`, letterSpacing: 1.2 }}>
              · 他想说什么…
            </span>
          )}
        </div>
      </div>)}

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
