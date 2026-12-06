/** Presentation-only buffer. The canonical message stays complete in the store. */
export class SmoothReplyText {
  private target = '';
  private characters: string[] = [];
  private count = 0;
  private credit = 0;
  private lastFrame = 0;
  private firstArrival: number | undefined;
  private received = 0;
  private arrivalRate = 50;

  get text(): string { return this.characters.slice(0, this.count).join(''); }
  get pending(): boolean { return this.count < this.characters.length; }

  update(target: string, now: number): void {
    if (target === this.target) return;
    const wasPending = this.pending;
    const next = Array.from(target);
    if (target.startsWith(this.target)) {
      if (this.firstArrival === undefined) this.firstArrival = now;
      else this.received += next.length - this.characters.length;
      const elapsed = now - this.firstArrival;
      // Ignore the initial burst; estimate the producer's average rather than
      // imitating its individual chunks. Display at 85% of that rate.
      if (elapsed >= 250) this.arrivalRate = this.received * 1000 / elapsed;
    } else {
      // Canonical scrubbing or stop can shorten/rewrite a stream. Keep only
      // the still-valid visible prefix, never replay removed text.
      let common = 0;
      while (common < this.count && common < next.length && this.characters[common] === next[common]) common++;
      if (common === 0 && this.count > 0 && next.length > 0) {
        // When a leading tag/action prefix (e.g. "<say>" or "*笑* ") is stripped
        // mid-reveal, align to the already-revealed body instead of replaying from 0.
        for (let start = 1; start < this.count; start++) {
          const revealedAfterStart = this.count - start;
          if (revealedAfterStart >= next.length) {
            if ((next.length >= 2 || start + next.length === this.characters.length) && next.every((ch, j) => this.characters[start + j] === ch)) {
              common = next.length;
              break;
            }
            continue;
          }
          let matches = true;
          for (let j = 0; j < revealedAfterStart; j++) {
            if (this.characters[start + j] !== next[j]) { matches = false; break; }
          }
          if (!matches) continue;
          const tailCheck = Math.min(next.length, this.characters.length - start);
          let tailOk = true;
          for (let j = revealedAfterStart; j < tailCheck; j++) {
            if (this.characters[start + j] !== next[j]) { tailOk = false; break; }
          }
          if (tailOk && (revealedAfterStart >= 2 || revealedAfterStart === next.length)) {
            common = revealedAfterStart;
            break;
          }
        }
      }
      this.count = common;
      this.credit = 0;
    }
    this.target = target;
    this.characters = next;
    if (!wasPending) this.lastFrame = now;
  }

  tick(now: number): string {
    // No catch-up burst after a background tab or a long main-thread stall.
    const elapsed = Math.max(0, Math.min(64, now - this.lastFrame));
    this.lastFrame = now;
    const speed = Math.min(90, Math.max(8, this.arrivalRate * 0.85));
    this.credit += elapsed * speed / 1000;
    const step = Math.floor(this.credit);
    this.count = Math.min(this.characters.length, this.count + step);
    this.credit -= step;
    if (!this.pending) this.credit = 0;
    return this.text;
  }

  finish(): string {
    this.count = this.characters.length;
    this.credit = 0;
    return this.text;
  }
}