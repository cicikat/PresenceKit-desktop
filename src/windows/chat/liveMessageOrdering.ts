/**
 * Pure causal-anchor insertion and multi-segment render queue for live chat
 * messages. Keeps multi-part replies contiguous and anchored to their owner
 * turn even when WS, HTTP fallback, tool activity, or streaming paths arrive
 * out of order.
 */

export interface OrderableMessage {
  id: string;
  role: string;
  requestId?: string;
  turnId?: string;
  toolActivities?: ReadonlyArray<{ request_id?: string }>;
}

export interface LiveInsertOptions {
  /** Earlier bubble IDs from the same multi-part reply. */
  afterIds?: readonly string[];
  /** Request ID of the owner turn, anchoring the first reply/tool/stream bubble after its user turn. */
  requestId?: string;
  /** True for tool chains so they anchor after the user/previous tool, before any assistant reply. */
  isToolChain?: boolean;
}

function belongsToRequest(item: OrderableMessage, requestId: string): boolean {
  if (item.requestId === requestId) return true;
  if (item.role === 'user' && item.id === requestId) return true;
  return Boolean(item.toolActivities?.some(activity => activity.request_id === requestId));
}

export function hasRequestAnchor(previous: readonly OrderableMessage[], requestId?: string): boolean {
  if (!requestId) return false;
  return previous.some(item => belongsToRequest(item, requestId));
}

export function insertLiveMessage<T extends OrderableMessage>(
  previous: readonly T[],
  message: T,
  options: LiveInsertOptions = {},
): T[] {
  const afterIds = options.afterIds;
  if (afterIds?.length) {
    const afterSet = new Set(afterIds);
    for (let i = previous.length - 1; i >= 0; i--) {
      if (afterSet.has(previous[i].id)) {
        return [...previous.slice(0, i + 1), message, ...previous.slice(i + 1)];
      }
    }
  }

  const requestId = options.requestId ?? message.requestId;
  if (message.role === 'assistant' && !options.isToolChain &&
      (message.turnId?.startsWith('query_') || (requestId && previous.some(item =>
        item.role === 'user' && belongsToRequest(item, requestId) && item.turnId?.startsWith('query_'))))) {
    return [...previous, message];
  }
  if (requestId) {
    for (let i = previous.length - 1; i >= 0; i--) {
      const item = previous[i];
      if (!belongsToRequest(item, requestId)) continue;
      if (options.isToolChain && item.role === 'assistant') continue;
      return [...previous.slice(0, i + 1), message, ...previous.slice(i + 1)];
    }
  }

  // A replay or a delayed segment may only carry the canonical turn.
  if (message.turnId) {
    for (let i = previous.length - 1; i >= 0; i--) {
      const item = previous[i];
      if (item.turnId !== message.turnId || (options.isToolChain && item.role === 'assistant')) continue;
      return [...previous.slice(0, i + 1), message, ...previous.slice(i + 1)];
    }
  }
  return [...previous, message];
}

interface QueuedSegment {
  timer: ReturnType<typeof setTimeout>;
  run: () => void;
}

export class SegmentRenderQueue {
  private queue: QueuedSegment[] = [];

  get length(): number {
    return this.queue.length;
  }

  /**
   * Schedule a multi-part reply: part 0 renders synchronously; parts 1..N-1
   * drip via staggered timers unless flushed early by a subsequent tail turn.
   */
  schedule(
    partsCount: number,
    pushPart: (index: number) => void,
    options: {
      flushExisting?: boolean;
      random?: () => number;
    } = {},
  ): void {
    if (partsCount <= 0) return;
    if (options.flushExisting) this.flushPending();

    pushPart(0);

    const rand = options.random ?? Math.random;
    let cumDelay = 0;
    for (let i = 1; i < partsCount; i++) {
      cumDelay += 100 + rand() * 900;
      const segIdx = i;
      const entry: QueuedSegment = {
        timer: undefined as unknown as ReturnType<typeof setTimeout>,
        run: () => {
          this.queue = this.queue.filter(item => item !== entry);
          pushPart(segIdx);
        },
      };
      entry.timer = setTimeout(entry.run, cumDelay);
      this.queue.push(entry);
    }
  }

  /** Synchronously materialize all pending segments in order before a new tail turn starts. */
  flushPending(): void {
    if (this.queue.length === 0) return;
    const pending = [...this.queue];
    this.queue = [];
    for (const entry of pending) {
      clearTimeout(entry.timer);
      entry.run();
    }
  }

  /** Cancel all pending timers without rendering (used on unmount). */
  clear(): void {
    for (const entry of this.queue) clearTimeout(entry.timer);
    this.queue = [];
  }
}
