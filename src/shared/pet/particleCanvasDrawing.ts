import type { PetMouseReaction, PetSnapshot } from "./types";
import type { Dot } from "./particleSimulation";

type Rgb = [number, number, number];

export interface Palette {
  primary: Rgb;
  secondary: Rgb;
  glow: Rgb;
}

export interface Blob {
  orbitRadius: number;
  angle: number;
  speed: number;
  size: number;
  phase: number;
  breathSpeed: number;
  x: number;
  y: number;
}

export interface Accent {
  orbitRadius: number;
  angle: number;
  speed: number;
  size: number;
  phase: number;
}

export interface VisualState {
  palette: Palette;
  alpha: number;
  speed: number;
  orbit: number;
  wobble: number;
  breathRate: number;
  breathDepth: number;
  coreScale: number;
  pulse: number;
}

const PALETTES: Record<string, Palette> = {
  平静: {
    primary: [184, 158, 226],
    secondary: [211, 194, 241],
    glow: [255, 251, 255],
  },
  开心: {
    primary: [226, 153, 193],
    secondary: [243, 194, 218],
    glow: [255, 240, 248],
  },
  低落: {
    primary: [116, 132, 188],
    secondary: [158, 174, 215],
    glow: [213, 222, 247],
  },
  病娇: {
    primary: [148, 108, 186],
    secondary: [189, 150, 213],
    glow: [236, 211, 246],
  },
  分心: {
    primary: [164, 153, 204],
    secondary: [197, 187, 225],
    glow: [235, 229, 248],
  },
  生气: {
    primary: [196, 129, 128],
    secondary: [225, 172, 162],
    glow: [255, 227, 211],
  },
  惊讶: {
    primary: [220, 184, 112],
    secondary: [240, 215, 161],
    glow: [255, 245, 214],
  },
  thinking: {
    primary: [221, 190, 158],
    secondary: [239, 216, 188],
    glow: [255, 247, 225],
  },
  sleepy: {
    primary: [101, 118, 174],
    secondary: [143, 157, 202],
    glow: [204, 213, 241],
  },
};

const rgba = ([r, g, b]: Rgb, alpha: number) => `rgba(${r}, ${g}, ${b}, ${alpha})`;
const lerp = (current: number, target: number, amount: number) => current + (target - current) * amount;
const lerpRgb = (current: Rgb, target: Rgb, amount: number): Rgb => [
  lerp(current[0], target[0], amount),
  lerp(current[1], target[1], amount),
  lerp(current[2], target[2], amount),
];

const MOOD_MOTION: Record<string, Pick<VisualState, "speed" | "orbit" | "wobble" | "breathRate" | "breathDepth">> = {
  平静: { speed: 1, orbit: 1, wobble: 1, breathRate: 1, breathDepth: 1 },
  开心: {
    speed: 1.28,
    orbit: 1.08,
    wobble: 1.22,
    breathRate: 1.28,
    breathDepth: 1.18,
  },
  低落: {
    speed: 0.58,
    orbit: 0.88,
    wobble: 0.58,
    breathRate: 0.72,
    breathDepth: 0.86,
  },
  病娇: {
    speed: 0.82,
    orbit: 0.76,
    wobble: 0.72,
    breathRate: 1.12,
    breathDepth: 1.12,
  },
  分心: {
    speed: 0.9,
    orbit: 1.16,
    wobble: 1.32,
    breathRate: 0.92,
    breathDepth: 0.88,
  },
  生气: {
    speed: 1.52,
    orbit: 1.04,
    wobble: 1.5,
    breathRate: 1.55,
    breathDepth: 1.28,
  },
  惊讶: {
    speed: 1.36,
    orbit: 1.2,
    wobble: 1.12,
    breathRate: 1.34,
    breathDepth: 1.34,
  },
};

export function visualTarget(state: PetSnapshot): VisualState {
  const motion = MOOD_MOTION[state.mood] ?? MOOD_MOTION["平静"];
  const presence =
    state.presence === "away"
      ? {
          alpha: 0.46,
          speed: 0.34,
          orbit: 0.62,
          wobble: 0.5,
          breathRate: 0.68,
          coreScale: 0.82,
        }
      : state.presence === "idle"
        ? {
            alpha: 0.76,
            speed: 0.62,
            orbit: 0.86,
            wobble: 0.72,
            breathRate: 0.82,
            coreScale: 0.92,
          }
        : {
            alpha: 1,
            speed: 1,
            orbit: 1,
            wobble: 1,
            breathRate: 1,
            coreScale: 1,
          };
  const thinking = state.thinking
    ? {
        speed: 0.72,
        orbit: 0.72,
        wobble: 0.68,
        breathRate: 1.08,
        coreScale: 0.94,
        pulse: 1,
      }
    : { speed: 1, orbit: 1, wobble: 1, breathRate: 1, coreScale: 1, pulse: 0 };

  return {
    palette: state.thinking
      ? PALETTES.thinking
      : state.presence === "away"
        ? PALETTES.sleepy
        : (PALETTES[state.mood] ?? PALETTES["平静"]),
    alpha: presence.alpha,
    speed: motion.speed * presence.speed * thinking.speed,
    orbit: motion.orbit * presence.orbit * thinking.orbit,
    wobble: motion.wobble * presence.wobble * thinking.wobble,
    breathRate: motion.breathRate * presence.breathRate * thinking.breathRate,
    breathDepth: motion.breathDepth,
    coreScale: presence.coreScale * thinking.coreScale,
    pulse: thinking.pulse,
  };
}

export function approachVisual(current: VisualState, target: VisualState, delta: number) {
  const amount = 1 - Math.exp(-delta * 1.8);
  current.palette = {
    primary: lerpRgb(current.palette.primary, target.palette.primary, amount),
    secondary: lerpRgb(current.palette.secondary, target.palette.secondary, amount),
    glow: lerpRgb(current.palette.glow, target.palette.glow, amount),
  };
  current.alpha = lerp(current.alpha, target.alpha, amount);
  current.speed = lerp(current.speed, target.speed, amount);
  current.orbit = lerp(current.orbit, target.orbit, amount);
  current.wobble = lerp(current.wobble, target.wobble, amount);
  current.breathRate = lerp(current.breathRate, target.breathRate, amount);
  current.breathDepth = lerp(current.breathDepth, target.breathDepth, amount);
  current.coreScale = lerp(current.coreScale, target.coreScale, amount);
  current.pulse = lerp(current.pulse, target.pulse, amount);
}

export function makeBlobs(width: number, height: number): Blob[] {
  const centerX = width / 2;
  const centerY = height / 2;
  return Array.from({ length: 6 }, (_, index) => ({
    orbitRadius: 28 + Math.random() * 34,
    angle: (Math.PI * 2 * index) / 6 + (Math.random() - 0.5) * 0.32,
    speed: (0.16 + Math.random() * 0.18) * (index % 2 === 0 ? 1 : -1),
    size: 24 + Math.random() * 11,
    phase: Math.random() * Math.PI * 2,
    breathSpeed: 0.76 + Math.random() * 0.68,
    x: centerX,
    y: centerY,
  }));
}

export function makeAccents(): Accent[] {
  return Array.from({ length: 7 }, (_, index) => ({
    orbitRadius: 58 + Math.random() * 32,
    angle: (Math.PI * 2 * index) / 7 + Math.random() * 0.4,
    speed: (0.11 + Math.random() * 0.16) * (index % 2 === 0 ? 1 : -1),
    size: 1.1 + Math.random() * 1.2,
    phase: Math.random() * Math.PI * 2,
  }));
}

export function makeScatterDots(width: number, height: number): Dot[] {
  return Array.from({ length: 60 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    vx: (Math.random() - 0.5) * 1.2,
    vy: (Math.random() - 0.5) * 1.2,
    homeX: width / 2,
    homeY: height / 2,
  }));
}

export function makeNetworkDots(width: number, height: number): Dot[] {
  const cx = width / 2;
  const cy = height / 2;
  const rings: { radius: number; count: number }[] = [
    { radius: 30, count: 5 },
    { radius: 60, count: 10 },
    { radius: 90, count: 14 },
    { radius: 118, count: 10 },
  ];
  const dots: Dot[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const a = (Math.PI * 2 * i) / ring.count;
      const hx = cx + Math.cos(a) * ring.radius;
      const hy = cy + Math.sin(a) * ring.radius;
      dots.push({
        x: hx + (Math.random() - 0.5) * 4,
        y: hy + (Math.random() - 0.5) * 4,
        vx: 0,
        vy: 0,
        homeX: hx,
        homeY: hy,
      });
    }
  }
  for (let i = 0; i < 10; i++) {
    const hx = cx + (Math.random() - 0.5) * 160;
    const hy = cy + (Math.random() - 0.5) * 160;
    dots.push({
      x: hx,
      y: hy,
      vx: (Math.random() - 0.5) * 0.5,
      vy: (Math.random() - 0.5) * 0.5,
      homeX: hx,
      homeY: hy,
    });
  }
  return dots;
}

export function renderScatter(ctx: CanvasRenderingContext2D, dots: Dot[], palette: Palette, alphaScale: number) {
  for (let i = 0; i < dots.length; i++) {
    for (let j = i + 1; j < dots.length; j++) {
      const d = Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y);
      if (d < 35) {
        ctx.strokeStyle = rgba(palette.primary, (1 - d / 35) * 0.196 * alphaScale);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(dots[i].x, dots[i].y);
        ctx.lineTo(dots[j].x, dots[j].y);
        ctx.stroke();
      }
    }
  }
  for (const dot of dots) {
    ctx.fillStyle = rgba(palette.primary, 0.55 * alphaScale);
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function renderNetwork(ctx: CanvasRenderingContext2D, dots: Dot[], palette: Palette, alphaScale: number) {
  for (let i = 0; i < dots.length; i++) {
    for (let j = i + 1; j < dots.length; j++) {
      const d = Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y);
      if (d < 80) {
        ctx.strokeStyle = rgba(palette.primary, (1 - d / 80) * 0.47 * alphaScale);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(dots[i].x, dots[i].y);
        ctx.lineTo(dots[j].x, dots[j].y);
        ctx.stroke();
      }
    }
  }
  for (const dot of dots) {
    ctx.fillStyle = rgba(palette.primary, 0.12 * alphaScale);
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgba(palette.primary, 0.7 * alphaScale);
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawBlob(
  context: CanvasRenderingContext2D,
  blob: Blob,
  palette: Palette,
  radius: number,
  alphaScale: number,
) {
  for (const [scale, alpha] of [
    [3, 0.045],
    [2.1, 0.09],
    [1.45, 0.18],
    [1, 0.42],
    [0.62, 0.66],
  ] as const) {
    context.fillStyle = rgba(palette.primary, alpha * alphaScale);
    context.beginPath();
    context.arc(blob.x, blob.y, radius * scale, 0, Math.PI * 2);
    context.fill();
  }

  const highlightRadius = Math.max(2, radius * 0.22);
  context.fillStyle = rgba(palette.glow, 0.4 * alphaScale);
  context.beginPath();
  context.arc(blob.x + radius * 0.24, blob.y - radius * 0.24, highlightRadius, 0, Math.PI * 2);
  context.fill();
}

export function drawCore(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  palette: Palette,
  breathWave: number,
  thinkingWave: number,
  alphaScale: number,
  coreScale: number,
) {
  const pulse = breathWave * 7 + thinkingWave * 2.5;
  for (const [radius, alpha] of [
    [86 + pulse * 2.1, 0.055],
    [58 + pulse * 1.5, 0.12],
    [39 + pulse, 0.25],
    [25 + pulse * 0.62, 0.56],
    [12 + pulse * 0.28, 0.88],
  ] as const) {
    context.fillStyle = rgba(palette.glow, alpha * alphaScale);
    context.beginPath();
    context.arc(centerX, centerY, radius * coreScale, 0, Math.PI * 2);
    context.fill();
  }

  context.fillStyle = rgba([255, 255, 255], (0.9 + breathWave * 0.07) * alphaScale);
  context.beginPath();
  context.arc(centerX, centerY, (5.5 + breathWave * 1.4) * coreScale, 0, Math.PI * 2);
  context.fill();
}

export function drawAccent(
  context: CanvasRenderingContext2D,
  accent: Accent,
  centerX: number,
  centerY: number,
  palette: Palette,
  time: number,
  alphaScale: number,
  delta: number,
  visual: VisualState,
) {
  accent.angle += accent.speed * delta * visual.speed;
  const wobble = Math.sin(time * 0.8 + accent.phase) * 5 * visual.wobble;
  const radius = accent.orbitRadius * visual.orbit + wobble;
  const x = centerX + Math.cos(accent.angle) * radius;
  const y = centerY + Math.sin(accent.angle) * radius * 0.86;
  const alpha = (0.18 + (Math.sin(time * 1.3 + accent.phase) + 1) * 0.08) * alphaScale;

  context.fillStyle = rgba(palette.secondary, alpha);
  context.beginPath();
  context.arc(x, y, accent.size * 2.2, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = rgba(palette.glow, Math.min(0.62, alpha * 1.8));
  context.beginPath();
  context.arc(x, y, accent.size, 0, Math.PI * 2);
  context.fill();
}

export function drawInteractionPulse(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  reaction: PetMouseReaction | null,
  reactionStartedAt: number,
  timestamp: number,
) {
  if (!reaction || !reactionStartedAt) return;
  const progress = Math.min(1, (timestamp - reactionStartedAt) / 800);
  if (progress >= 1) return;
  const nuzzle = reaction.kind === "nuzzle";
  const radius = nuzzle ? 28 + progress * 70 : 92 - progress * 42;
  const alpha = Math.sin(progress * Math.PI) * (nuzzle ? 0.42 : 0.32);
  context.strokeStyle = nuzzle ? `rgba(255, 219, 238, ${alpha})` : `rgba(220, 205, 255, ${alpha})`;
  context.lineWidth = nuzzle ? 2.4 : 1.8;
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.stroke();
}
