import { describe, expect, it } from "vitest";
import { getBlinkPulse, lerp, type BlinkState } from "./animationMath";

const moods = { 平静: { blinkInterval: 1000, blinkJitter: 0.4 } } as const;

describe("stage animation math", () => {
  it("smooths a parameter by the requested fraction", () => {
    expect(lerp(2, 10, 0.25)).toBe(4);
  });

  it("keeps the triangular blink pulse and advances state at completion", () => {
    const state: BlinkState = { phase: "idle", nextAt: 10, startedAt: 0 };
    expect(getBlinkPulse(state, 10, "平静", moods, () => 0.5)).toBe(0);
    expect(state).toEqual({ phase: "blink", nextAt: 10, startedAt: 10 });
    expect(getBlinkPulse(state, 40, "平静", moods, () => 0.5)).toBe(0.5);
    expect(getBlinkPulse(state, 70, "平静", moods, () => 0.5)).toBe(1);
    expect(getBlinkPulse(state, 100, "平静", moods, () => 0.5)).toBe(0.5);
    expect(getBlinkPulse(state, 130, "平静", moods, () => 0.5)).toBe(0);
    expect(state).toEqual({ phase: "idle", nextAt: 1130, startedAt: 10 });
  });

  it("preserves the minimum blink interval under maximum negative jitter", () => {
    const state: BlinkState = { phase: "blink", nextAt: 0, startedAt: 0 };
    getBlinkPulse(state, 120, "平静", moods, () => 0);
    expect(state.nextAt).toBe(720);
  });
});
