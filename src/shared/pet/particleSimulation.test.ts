import { describe, expect, it } from "vitest";
import { applyRadialAcceleration, tickDots, type Dot } from "./particleSimulation";

const makeDot = (overrides: Partial<Dot> = {}): Dot => ({
  x: 5,
  y: 5,
  vx: 0,
  vy: 0,
  homeX: 5,
  homeY: 5,
  ...overrides,
});

const tick = (dot: Dot, bounceEdges: boolean, delta = 1 / 60) =>
  tickDots([dot], { x: -1000, y: -1000 }, 10, 10, delta, 1, 0, 1, 0, bounceEdges);

describe("particleSimulation", () => {
  it("applies radial acceleration away from the center and handles a dot at center", () => {
    const dots = [makeDot({ x: 13, y: 5 }), makeDot()];
    applyRadialAcceleration(dots, 5, 5, 2, 0.5);
    expect(dots[0]).toMatchObject({ vx: 1, vy: 0 });
    expect(dots[1]).toMatchObject({ vx: 0, vy: 0 });
  });

  it("clamps overshot scatter dots to each edge and reverses outward velocity", () => {
    const dot = makeDot({ x: 0.2, y: 9.8, vx: -1, vy: 1 });
    tick(dot, true);
    expect(dot).toMatchObject({ x: 0, y: 10, vx: 1, vy: -1 });
  });

  it("leaves network dots unconstrained by canvas bounds", () => {
    const dot = makeDot({ x: 0.2, y: 9.8, vx: -1, vy: 1 });
    tick(dot, false);
    expect(dot).toMatchObject({ x: -0.8, y: 10.8, vx: -1, vy: 1 });
  });

  it("preserves delta-to-60fps scaling for velocity integration", () => {
    const dot = makeDot({ x: 5, y: 5, vx: 1, vy: 0 });
    tick(dot, false, 1 / 120);
    expect(dot.x).toBe(5.5);
  });
});
