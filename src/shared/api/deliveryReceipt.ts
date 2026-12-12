import { invokeGated, isRealitySessionCurrent } from './authGate';
import type { RealitySessionSnapshot } from './sessionScope';

interface Receipt {
  readonly v: 1;
  readonly channel: 'desktop';
  readonly char_id: string;
  readonly turn_id: string;
  readonly request_id: string;
  readonly expires_at: number;
  readonly proof: string;
}

interface FinalResponse {
  state?: string;
  status?: string;
  incomplete?: boolean;
  critical_written?: boolean;
  domain?: string;
  char_id?: string;
  turn_id?: string;
  request_id?: string;
  reply: string;
}

export interface DeliveryReceiptCandidate {
  readonly requestId: string;
  readonly turnId: string;
  readonly expiresAt: number;
  confirm(stillAccepted: () => boolean): Promise<void>;
}

const attached = new WeakMap<FinalResponse, DeliveryReceiptCandidate>();
const id = /^[A-Za-z0-9_:-]{1,128}$/;
const request = /^dc-[0-9]{13}-[a-f0-9]{32}$/;

function decode(value: unknown, reply: FinalResponse, requestId: string,
  scope: RealitySessionSnapshot): Receipt | undefined {
  if (reply.critical_written !== true || reply.domain !== 'reality' ||
      (reply.state && reply.state !== 'completed') || (reply.status && reply.status !== 'completed') ||
      reply.incomplete || typeof reply.reply !== 'string' || !reply.reply.trim() ||
      scope.grant.domain !== 'reality' || reply.char_id !== scope.grant.char_id ||
      !reply.turn_id || !id.test(reply.turn_id) || !request.test(requestId) || reply.request_id !== requestId ||
      !value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 7) return;
  const row = value as Partial<Receipt>;
  if (row.v !== 1 || row.channel !== 'desktop' || row.char_id !== reply.char_id ||
      row.turn_id !== reply.turn_id || row.request_id !== requestId ||
      typeof row.expires_at !== 'number' || !Number.isSafeInteger(row.expires_at) ||
      row.expires_at <= Date.now() / 1000 || row.expires_at > Math.ceil(scope.grant.expires_at) ||
      typeof row.proof !== 'string' || row.proof.length !== 64 || !/^[a-f0-9]{64}$/.test(row.proof)) return;
  return Object.freeze({
    v: 1, channel: 'desktop', char_id: row.char_id, turn_id: row.turn_id,
    request_id: row.request_id, expires_at: row.expires_at, proof: row.proof,
  });
}

export function bindDeliveryReceipt<T extends FinalResponse>(
  response: T & { delivery_receipt?: unknown }, requestId: string | undefined,
  scope: RealitySessionSnapshot,
): T {
  // Never include proof in observable chat state, history, or persisted request journals.
  const { delivery_receipt, ...plain } = response;
  const projected = plain as T;
  const wire = requestId && decode(delivery_receipt, projected, requestId, scope);
  if (wire) attached.set(projected, {
    requestId: wire.request_id, turnId: wire.turn_id, expiresAt: wire.expires_at,
    async confirm(stillAccepted) {
      if (!stillAccepted() || wire.expires_at <= Date.now() / 1000 ||
          !await isRealitySessionCurrent(scope) || !stillAccepted()) return;
      await invokeGated('confirm_chat_delivery_receipt', { receipt: wire }, scope);
    },
  });
  return projected;
}

export function takeDeliveryReceipt(response: FinalResponse): DeliveryReceiptCandidate | undefined {
  const receipt = attached.get(response);
  attached.delete(response);
  return receipt;
}
