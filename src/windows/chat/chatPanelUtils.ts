import { t } from '../../shared/i18n';
import type { ReplyQuote } from './replyFocus';
// Pure conversions, message types and small helpers extracted from
// ChatPanel.tsx (Phase 2). No React / no side effects beyond newId().
import { type CSSProperties } from 'react';
import { format, parseISO } from 'date-fns';
import { isToolActivity, mergeToolActivity, type ToolActivity } from '../../shared/api/toolActivity';
import { dreamGetState } from '../../shared/api/dream';
import { type RealityMessageScope } from '../../shared/api/realityMessageScope';
import { ChatArtifactPayload, ChatLogEntry, NarrativeSegment, StickerPayload } from '../../shared/api/types';
import { groupToolsIntoTurns, stableHistoryId } from './chatHistoryMerge';
import { splitReplyParagraphs } from './replyParagraphs';
import { historyToolActivity } from './historyToolActivity';
import { MainLayoutId } from '../../shared/layout/contract';
import { prunePendingSegments } from './correlation';
import { type DraftAttachment } from './draftAttachments';
import { safeChatPrefix, type ChatDelivery, type ReplyAvailability, type ReplyIdentity } from './chatReconciliation';
import { historyAssistantParts, historyReplyTo, historyUserPart, type HistoryImage } from './chatHistory';

export function splitReply(text: string): string[] {
  return splitReplyParagraphs(text);
}

export function mainLayoutGrid(layout: MainLayoutId): CSSProperties {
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
export function truncateForPreview(text: string, max = 60): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

// reply_to.text 契约截断至 200 字（Emerald-presence docs/backend-integration.md）。
export function truncateForReplyTo(text: string, max = 200): string {
  return text.trim().slice(0, max);
}

// Strip leading parenthetical action/narration blocks so that raw HTTP reply and
// cleaned message_segments content can be matched against each other for dedup.
export function normalizeForDedup(text: string): string {
  return text
    .replace(/^([（(][^）)\n]*[）)]\s*)+/, '')
    .replace(/^(\*{1,3}[^*\n]*\*{1,3}\s*)+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .toLowerCase();
}

// Dedup identity for one assistant reply arriving via WS or HTTP fallback.
export function segmentDedupInfo(
  fullText: string,
  stickerDataUrl: string | undefined,
  firstArtifactId: string | undefined,
  wsMsgId: string | undefined,
): { contentHashRaw: string; contentHashNormalized: string; appendSource: 'ws' | 'fallback' } {
  const dedupContent = fullText || stickerDataUrl || firstArtifactId || '';
  return {
    contentHashRaw: dedupContent.slice(0, 32).replace(/\s+/g, ' '),
    contentHashNormalized: normalizeForDedup(dedupContent),
    appendSource: wsMsgId ? 'ws' : 'fallback',
  };
}

// ── 日期工具 ────────────────────────────────────────────────────────────────

export function todayStr() {
  return format(new Date(), 'yyyy-MM-dd');
}

export function formatDateCN(dateStr: string): string {
  const d = parseISO(dateStr);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

// ── 消息类型 ────────────────────────────────────────────────────────────────

export interface ChatMsg {
  toolActivities?: ToolActivity[];
  narration?: boolean;
  id: string;
  // Stable React key preserved across live -> history absorption so background
  // refreshes never remount visible bubbles or replay their entrance animation.
  renderKey?: string;
  role: 'user' | 'assistant' | 'system' | 'divider' | 'raw_fallback' | 'no_more';
  requestId?: string;
  historyDate?: string;
  attachmentPreviews?: string[];
  images?: HistoryImage[];
  delivery?: ChatDelivery;
  quotaExhausted?: boolean;
  replyAvailability?: ReplyAvailability;
  replyIdentity?: ReplyIdentity;
  retryDraft?: { text: string; attachments: DraftAttachment[]; quote?: ReplyQuote };
  text: string;
  time: number;
  speakerId?: string; // char_id; absent = owner (right bubble)
  replyTo?: ReplyQuote;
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

export interface FallbackRecord {
  sourceKind: 'send' | 'wake' | 'upload';
  msgId?: string;
  normalizedHash: string;
  renderedAt: number;
  renderedMsgIds: string[];
}

export interface RealityChannelMessage extends RealityMessageScope {
  request_id?: string;
  turn_id?: string;
  content: string;
  msg_id: string;
  source?: string;
  sticker?: StickerPayload;
  artifacts?: ChatArtifactPayload[];
}

export interface PendingRealitySegments {
  content: string;
  segments: NarrativeSegment[];
  receivedAt: number;
}

export interface ParkedRealityMessage extends RealityChannelMessage {
  pendingSegments?: PendingRealitySegments;
}

export const MAX_PARKED_REALITY_MESSAGES = 50;
export const MAX_WS_MSG_ID_MAPPINGS = 200;

export function pruneStalePendingSegments(map: Map<string, PendingRealitySegments>, now = Date.now()) {
  prunePendingSegments(map, now);
}

let _msgIdCounter = 0;
export function newId() { return `m-${Date.now()}-${++_msgIdCounter}`; }


export type HistoryStatus =
  | { kind: 'loading' }
  | { kind: 'ok' }
  | { kind: 'empty' }
  | { kind: 'error'; category: 'network' | 'unauthorized' | 'malformed'; statusCode: number | null; detail: string };

// Rust returns "HTTP 401 Unauthorized" / "HTTP 403 Forbidden" via format!("HTTP {}", resp.status())
export function classifyHistoryError(err: unknown): { category: 'network' | 'unauthorized' | 'malformed'; statusCode: number | null; detail: string } {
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

export async function describeDreamBlockedChat(): Promise<string | null> {
  try {
    const state = await dreamGetState();
    if (state.blocks_chat === false) return null;
    const active = ['DREAM_ACTIVE', 'DREAM_EXIT_REQUESTED', 'DREAM_CLOSING'].includes(state.status);
    return active || (!state.status && state.dream_state === 'dreaming') ? t('chat.send.dreamActive') : null;
  } catch {
    return null;
  }
}

// ── 把单日 entries 转成消息列表 ──────────────────────────────────────────────

export function entriesToMsgs(dateStr: string, entries: ChatLogEntry[], rawFallback: boolean): ChatMsg[] {
  if (rawFallback) {
    return [{
      id: stableHistoryId({ date: dateStr, entryIndex: 0, role: 'raw_fallback' }), role: 'raw_fallback', text: `(${formatDateCN(dateStr)}：早期格式，无法显示)`, time: 0, historyDate: dateStr,
    }];
  }
  const canonicalEvents = new Set(entries.flatMap(entry => isToolActivity(entry.tool_activity) ? [entry.tool_activity.event_id] : []));
  const msgs: ChatMsg[] = [];
  entries.forEach((entry, entryIndex) => {
    const ts = typeof entry.ts === 'number'
      ? entry.ts * 1000
      : (() => {
        const [h, min] = entry.time.split(':').map(Number);
        const d = parseISO(dateStr);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, min).getTime();
      })();

    const activity = historyToolActivity(entry, `${dateStr}:${entryIndex}`, ts);
    if (activity) {
      // A canonical activity replaces its matching old echo, even when the
      // backend still returns both in the same page.
      if (entry.entry_kind === 'narration' && entry.turn_id && canonicalEvents.has(entry.turn_id)) return;
      const previous = msgs[msgs.length - 1];
      if (activity.event_id.startsWith('legacy:') && previous?.toolActivities?.every(item => item.event_id.startsWith('legacy:'))) {
        activity.chain_id = previous.toolActivities[0].chain_id;
      }
      const chain = msgs.find(message => message.toolActivities?.[0]?.chain_id === activity.chain_id);
      if (chain) chain.toolActivities = mergeToolActivity(chain.toolActivities!, activity);
      else msgs.push({ id: stableHistoryId({ date: dateStr, entryIndex, role: 'assistant', chainId: activity.chain_id }), role: 'system', text: '', time: ts, turnId: entry.turn_id ?? activity.turn_id, historyDate: dateStr, toolActivities: [activity] });
    }
    const userPart = historyUserPart(entry);
    if (userPart) {
      msgs.push({ id: stableHistoryId({ date: dateStr, entryIndex, role: 'user', turnId: entry.turn_id, requestId: entry.request_id }), role: 'user', ...userPart, time: typeof entry.user_ts === 'number' && entry.user_ts > 0 ? entry.user_ts * 1000 : ts, turnId: entry.turn_id, userTurnId: entry.user_turn_id, requestId: entry.request_id, historyDate: dateStr, replyTo: historyReplyTo(entry) });
    }
    if (activity) return; // Structured and legacy tool rows never render raw result text.
    historyAssistantParts(entry).forEach(({ text, artifacts }, partIndex) => {
      if (safeChatPrefix(text) !== text) return;
      const narration = entry.entry_kind === 'narration';
      msgs.push({ id: stableHistoryId({ date: dateStr, entryIndex, partIndex, role: narration ? 'narration' : 'assistant', turnId: entry.turn_id }), role: narration ? 'system' : 'assistant', narration, text, artifacts, time: ts, turnId: entry.turn_id, historyDate: dateStr });
    });
  });
  // Backend emits tool entries before their turn entry ([tool, turn]); the
  // render order must be user -> tool -> assistant, so re-group by turn_id
  // (user_turn_id as the read-only fallback key for unanswered turns).
  // A query's user side is published at admission. Move only its delayed
  // response past the turns that actually completed during the wait.
  const grouped = groupToolsIntoTurns(msgs);
  const delayed = grouped.filter(m => m.role === 'assistant' && m.turnId?.startsWith('query_'));
  if (!delayed.length) return grouped;
  const result = grouped.filter(m => !delayed.includes(m));
  for (const reply of delayed.sort((a, b) => a.time - b.time)) {
    const at = result.findIndex(m => m.time > reply.time);
    result.splice(at < 0 ? result.length : at, 0, reply);
  }
  return result;
}

export function dividerMsg(dateStr: string): ChatMsg {
  return { id: `divider:${dateStr}`, role: 'divider', historyDate: dateStr, text: `── ${formatDateCN(dateStr)} ──`, time: 0 };
}

// ── UI 组件 ─────────────────────────────────────────────────────────────────

export function iconForFilename(name: string): string {
  const lower = name.toLowerCase();
  if (/\.(png|jpg|jpeg|gif|webp|bmp)$/.test(lower)) return 'attach';
  if (/\.(txt|md|docx|doc|pdf)$/.test(lower)) return 'attach';
  return 'attach';
}

// ── 流式气泡渲染 ─────────────────────────────────────────────────────────────

