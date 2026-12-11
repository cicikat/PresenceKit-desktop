import { describe, expect, it } from "vitest";
import { coverScale, gazeTargets, gestureTargets, postureBodyAngle, reactionTargets } from "./parameterMapping";

describe("stage parameter mapping", () => {
  it("maps point and away gaze without mutating inputs", () => {
    const point = { mode: "point" as const, x: -0.5, y: 1 };
    expect(gazeTargets(point)).toEqual({
      angle: { x: -15, y: 30 },
      eye: { x: -0.5, y: 1 },
    });
    expect(point).toEqual({ mode: "point", x: -0.5, y: 1 });
    expect(gazeTargets({ mode: "away", x: 0, y: 0 })).toEqual({
      angle: { x: 12, y: 0 },
      eye: { x: 0.5, y: 0 },
    });
    expect(gazeTargets(null)).toEqual({
      angle: { x: 0, y: 0 },
      eye: { x: 0, y: 0 },
    });
  });

  it("preserves gesture ramp, energy amplitude and authored tilt directions", () => {
    expect(gestureTargets("nod", 100, 0.5)).toMatchObject({
      angleX: 0,
      angleY: Math.sin(1.5) * 6,
    });
    expect(gestureTargets("tilt_l", 400, 0.5).angleZ).toBe(-10);
    expect(gestureTargets("lean_in", 100, 0.5).leanScale).toBe(1.015);
    expect(gestureTargets(null, 50, 1)).toEqual({
      angleX: 0,
      angleY: 0,
      angleZ: 0,
      leanScale: 1,
    });
  });

  it("ramps supported posture targets and ignores unsupported posture", () => {
    expect(postureBodyAngle("lean_in", 150, 0.5)).toBe(4);
    expect(postureBodyAngle("lean_back", 300, 0.5)).toBe(-8);
    expect(postureBodyAngle("shrink", 300, 1)).toBe(0);
  });

  it("returns decaying reaction envelopes and marks completion at the boundary", () => {
    expect(reactionTargets("shy", 300)).toEqual({
      eyeBoost: 0.15,
      cheek: 0,
      angleZ: 3,
      expired: false,
    });
    expect(reactionTargets("nuzzle", 400)).toEqual({
      eyeBoost: 0,
      cheek: 0.5,
      angleZ: Math.sin(20) * 2,
      expired: false,
    });
    expect(reactionTargets("shy", 600)).toEqual({
      eyeBoost: 0,
      cheek: 0,
      angleZ: 0,
      expired: true,
    });
  });

  it("uses cover scaling and the original zero-size fallback", () => {
    expect(coverScale(800, 600, 400, 400)).toBe(2);
    expect(coverScale(0, 0, 0, 0)).toBe(1);
  });
});
