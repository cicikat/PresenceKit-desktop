import { takeDeliveryReceipt, type DeliveryReceiptCandidate } from '../../shared/api/deliveryReceipt';
import type { ChatResponse } from '../../shared/api/types';
import { splitReply, type ChatMsg } from './chatPanelUtils';
import { safeChatPrefix } from './chatReconciliation';

interface Pending {
  candidate: DeliveryReceiptCandidate;
  parts: string[];
}

const MAX_PENDING = 48;

/** Acknowledges only the accepted final transcript, not network or stream events. */
export class ChatDeliveryAcceptance {
  private pending = new Map<string, Pending>();
  private attempted = new Map<string, number>();

  track(response: ChatResponse, expectedRequestId: string, settled: (id: string) => boolean) {
    const candidate = takeDeliveryReceipt(response);
    if (!candidate || candidate.requestId !== expectedRequestId ||
        this.attempted.has(candidate.turnId) || settled(candidate.requestId) ||
        safeChatPrefix(response.reply) !== response.reply) return;
    const parts = splitReply(response.reply);
    if (!parts.length) return;
    this.pending.set(candidate.turnId, { candidate, parts });
    if (this.pending.size > MAX_PENDING) this.pending.delete(this.pending.keys().next().value!);
  }

  flush(committed: () => readonly ChatMsg[], blocked: (turnId: string, requestId: string) => boolean) {
    const now = Date.now() / 1000;
    for (const [turnId, expires] of this.attempted) if (expires <= now) this.attempted.delete(turnId);
    for (const [turnId, { candidate, parts }] of this.pending) {
      const blockedNow = () => blocked(turnId, candidate.requestId);
      if (candidate.expiresAt <= now || blockedNow()) {
        this.pending.delete(turnId);
        continue;
      }
      const matches = () => {
        if (blockedNow()) return false;
        const rows = committed().filter(row => row.role === 'assistant' && row.turnId === turnId);
        return rows.length === parts.length && rows.every((row, i) =>
          !row.isStreaming && !row.deleted && (row.requestId === candidate.requestId ||
            (!row.requestId && Boolean(row.historyDate))) && row.text === parts[i]);
      };
      if (!matches()) continue;
      this.pending.delete(turnId);
      this.attempted.set(turnId, candidate.expiresAt);
      if (this.attempted.size > MAX_PENDING * 2) this.attempted.delete(this.attempted.keys().next().value!);
      // A rejected receipt never retries or changes the chat outcome.
      void candidate.confirm(matches).catch(() => {});
    }
  }

  clear() {
    this.pending.clear();
    this.attempted.clear();
  }
}
