/** Window-local draft. Only the composer subscribes; send/voice read the same value. */
export class ChatInputState {
  private value = '';
  private listeners = new Set<() => void>();
  get = (): string => this.value;
  set = (update: string | ((previous: string) => string)): void => {
    const next = typeof update === 'function' ? update(this.value) : update;
    if (next === this.value) return;
    this.value = next;
    this.listeners.forEach(listener => listener());
  };
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
}
