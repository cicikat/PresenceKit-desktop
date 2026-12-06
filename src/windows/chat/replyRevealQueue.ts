/** One transcript's reveal slots, ordered by the actual message list. */
export class ReplyRevealQueue {
  private slots = new Map<string, { order: number; complete: boolean }>();
  private listeners = new Set<() => void>();
  private revision = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = () => this.revision;
  private changed() { this.revision++; this.listeners.forEach(listener => listener()); }

  update(key: string, order: number, complete: boolean): void {
    const old = this.slots.get(key);
    if (old?.order === order && old.complete === complete) return;
    this.slots.set(key, { order, complete });
    this.changed();
  }
  remove(key: string): void { if (this.slots.delete(key)) this.changed(); }
  canReveal(key: string): boolean {
    for (const [id, slot] of [...this.slots].sort((a, b) => a[1].order - b[1].order)) {
      if (id === key) return true;
      if (!slot.complete) return false;
    }
    return false;
  }
}