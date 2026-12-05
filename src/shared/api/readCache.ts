export interface ReadSnapshot<T> { data: T | null; loading: boolean; error: boolean }

/** Bounded by the owning feature; no persistence, shared authority or request replay. */
export class ReadCache<T> {
  private snapshot: ReadSnapshot<T> = { data: null, loading: true, error: false };
  private loadedAt: number | null = null;
  private generation = 0;
  private pending: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  constructor(private readonly now: () => number = Date.now) {}
  get = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(snapshot: ReadSnapshot<T>) { this.snapshot = snapshot; this.listeners.forEach(listener => listener()); }
  invalidate() {
    this.generation++; this.pending = null; this.loadedAt = null;
    this.publish({ data: null, loading: true, error: false });
  }
  read(load: () => Promise<T>, ttl: number, force = false): Promise<void> {
    if (this.pending) return this.pending;
    if (!force && this.loadedAt !== null && this.now() - this.loadedAt < ttl) return Promise.resolve();
    const generation = this.generation;
    this.publish({ ...this.snapshot, loading: this.snapshot.data === null, error: false });
    const work = Promise.resolve().then(load).then(data => {
      if (generation !== this.generation) return;
      this.loadedAt = this.now(); this.publish({ data, loading: false, error: false });
    }, () => {
      if (generation === this.generation) this.publish({ ...this.snapshot, loading: false, error: true });
    }).finally(() => { if (this.pending === work) this.pending = null; });
    this.pending = work;
    return work;
  }
}
