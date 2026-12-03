import type { GazeDirective, GestureType, PostureType } from "../../room/avatarDirective";

export interface AxisTarget {
  x: number;
  y: number;
}

export function gazeTargets(gaze: GazeDirective | null | undefined): {
  angle: AxisTarget;
  eye: AxisTarget;
} {
  if (gaze?.mode === "point") {
    return {
      angle: { x: gaze.x * 30, y: gaze.y * 30 },
      eye: { x: gaze.x, y: gaze.y },
    };
  }
  if (gaze?.mode === "away") return { angle: { x: 12, y: 0 }, eye: { x: 0.5, y: 0 } };
  return { angle: { x: 0, y: 0 }, eye: { x: 0, y: 0 } };
}

export interface GestureTargets {
  angleX: number;
  angleY: number;
  angleZ: number;
  leanScale: number;
}

export function gestureTargets(
  gesture: GestureType | null | undefined,
  elapsedMs: number,
  energy: number,
): GestureTargets {
  const result: GestureTargets = {
    angleX: 0,
    angleY: 0,
    angleZ: 0,
    leanScale: 1,
  };
  if (!gesture) return result;
  const rampIn = Math.min(1, elapsedMs / 200);
  const osc = Math.sin(elapsedMs * 0.015) * rampIn * (0.5 + energy);
  switch (gesture) {
    case "nod":
      result.angleY = osc * 12;
      break;
    case "shake":
      result.angleX = osc * 12;
      break;
    case "tilt":
    case "tilt_r":
      result.angleZ = rampIn * 10;
      break;
    case "tilt_l":
      result.angleZ = -rampIn * 10;
      break;
    case "dip":
      result.angleY = -rampIn * 10;
      break;
    case "lean_in":
      result.leanScale = 1 + rampIn * 0.03;
      break;
  }
  return result;
}

export function postureBodyAngle(posture: PostureType | null | undefined, elapsedMs: number, energy: number): number {
  if (posture !== "lean_in" && posture !== "lean_back") return 0;
  const ramp = Math.min(1, elapsedMs / 300);
  return (posture === "lean_in" ? 8 : -8) * ramp * (0.5 + energy);
}

export interface ReactionTargets {
  eyeBoost: number;
  cheek: number;
  angleZ: number;
  expired: boolean;
}

export function reactionTargets(kind: "shy" | "nuzzle", elapsedMs: number): ReactionTargets {
  const duration = kind === "shy" ? 600 : 800;
  if (elapsedMs >= duration) return { eyeBoost: 0, cheek: 0, angleZ: 0, expired: true };
  const envelope = 1 - elapsedMs / duration;
  return kind === "shy"
    ? {
        eyeBoost: 0.3 * envelope,
        cheek: 0,
        angleZ: 6 * envelope,
        expired: false,
      }
    : {
        eyeBoost: 0,
        cheek: envelope,
        angleZ: Math.sin(elapsedMs * 0.05) * 4 * envelope,
        expired: false,
      };
}

/** Cover scaling used for background images; output matches the stage's previous max-fit calculation. */
export function coverScale(viewWidth: number, viewHeight: number, imageWidth: number, imageHeight: number): number {
  return Math.max(viewWidth / imageWidth, viewHeight / imageHeight) || 1;
}
