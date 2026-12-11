import type { Mood } from "../../state/store";

export interface BlinkState {
  phase: "idle" | "blink";
  nextAt: number;
  startedAt: number;
}

export type BlinkMoodTable = Partial<Record<Mood, { blinkInterval?: number; blinkJitter?: number }>>;

/** Linear interpolation used by stage parameter smoothing. */
export function lerp(current: number, target: number, rate: number): number {
  return current + (target - current) * rate;
}

/** Blink calculation mutates only the caller-owned blink ref state, not renderer/model state. */
export function getBlinkPulse(
  state: BlinkState,
  now: number,
  mood: Mood,
  moodTable: BlinkMoodTable,
  random: () => number,
): number {
  if (state.phase === "idle" && now >= state.nextAt) {
    state.phase = "blink";
    state.startedAt = now;
  }
  if (state.phase === "blink") {
    const half = 60;
    const elapsed = now - state.startedAt;
    if (elapsed < half) return elapsed / half;
    if (elapsed < half * 2) return 1 - (elapsed - half) / half;
    const entry = moodTable[mood];
    const interval = entry?.blinkInterval ?? 4500;
    const jitter = entry?.blinkJitter ?? 0.4;
    const variation = (random() * 2 - 1) * jitter * interval;
    state.nextAt = now + Math.max(500, interval + variation);
    state.phase = "idle";
    return 0;
  }
  return 0;
}
