import { useEffect, useRef } from "react";
import { DEFAULT_PET_SNAPSHOT, type PetMouseReaction, type PetSnapshot } from "./types";
import { loadPetVisualStyle, subscribePetVisualStyle, type PetVisualStyle } from "./petVisualStyle";
import { loadPetRippleSettings, subscribePetRippleSettings, type PetRippleSettings } from "./petRippleSettings";
import { applyRadialAcceleration, tickDots, type Dot } from "./particleSimulation";
import {
  approachVisual,
  drawAccent,
  drawBlob,
  drawCore,
  drawInteractionPulse,
  makeAccents,
  makeBlobs,
  makeNetworkDots,
  makeScatterDots,
  renderNetwork,
  renderScatter,
  visualTarget,
  type Accent,
  type Blob,
} from "./particleCanvasDrawing";

interface Ripple {
  x: number;
  y: number;
  radius: number;
  life: number;
}

export function ParticleCanvas({
  snapshot,
  reaction,
  volume = 0,
  paused = false,
}: {
  snapshot: PetSnapshot;
  reaction?: PetMouseReaction | null;
  volume?: number;
  paused?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snapshotRef = useRef(snapshot);
  const reactionRef = useRef<PetMouseReaction | null>(reaction ?? null);
  const reactionStartedAtRef = useRef(0);
  const mouseRef = useRef({ x: -1000, y: -1000 });
  const styleRef = useRef<PetVisualStyle>(loadPetVisualStyle());
  const rippleRef = useRef<Ripple[]>([]);
  const rippleSettingsRef = useRef<PetRippleSettings>(loadPetRippleSettings());
  const volumeRef = useRef(volume);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    reactionRef.current = reaction ?? null;
    reactionStartedAtRef.current = reaction ? performance.now() : 0;
  }, [reaction]);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(
    () =>
      subscribePetVisualStyle((style) => {
        styleRef.current = style;
      }),
    [],
  );
  useEffect(
    () =>
      subscribePetRippleSettings((s) => {
        rippleSettingsRef.current = s;
      }),
    [],
  );

  useEffect(() => {
    if (paused) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let blobs: Blob[] = [];
    let accents: Accent[] = [];
    let scatterDots: Dot[] = [];
    let networkDots: Dot[] = [];
    let lastTimestamp = 0;
    const visual = visualTarget(DEFAULT_PET_SNAPSHOT);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      blobs = makeBlobs(width, height);
      accents = makeAccents();
      scatterDots = makeScatterDots(width, height);
      networkDots = makeNetworkDots(width, height);
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = (timestamp: number) => {
      const state = snapshotRef.current;
      const delta = lastTimestamp ? Math.min(0.05, (timestamp - lastTimestamp) / 1000) : 1 / 60;
      lastTimestamp = timestamp;
      approachVisual(visual, visualTarget(state), delta);
      const palette = visual.palette;
      const alphaScale = visual.alpha;
      const centerX = width / 2;
      const centerY = height / 2;
      const time = timestamp / 1000;
      const breathWave = (Math.sin(time * 1.75 * visual.breathRate) + 1) / 2;
      const thinkingWave = ((Math.sin(time * 4.8) + 1) / 2) * visual.pulse;

      context.globalCompositeOperation = "destination-in";
      context.fillStyle = "rgba(0, 0, 0, 0.86)";
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = "source-over";

      const style = styleRef.current;
      const volumeBoost = 1 + volumeRef.current * 3;
      if (style === "fluid") {
        for (const blob of blobs) {
          blob.angle += blob.speed * delta * visual.speed;
          const wobble = Math.sin(time * 0.7 + blob.phase) * 7 * visual.wobble;
          const orbit = blob.orbitRadius * visual.orbit * volumeBoost + wobble;
          let x = centerX + Math.cos(blob.angle) * orbit;
          let y = centerY + Math.sin(blob.angle) * orbit * 0.84;
          const dx = x - mouseRef.current.x;
          const dy = y - mouseRef.current.y;
          const distance = Math.hypot(dx, dy);
          if (distance > 0 && distance < 68) {
            const force = (1 - distance / 68) * 17;
            x += (dx / distance) * force;
            y += (dy / distance) * force;
          }
          blob.x = x;
          blob.y = y;
          const localBreath =
            Math.sin(time * blob.breathSpeed * visual.breathRate + blob.phase) * 2.6 * visual.breathDepth;
          const syncedBreath = breathWave * 5.2 * visual.breathDepth + thinkingWave * 1.8;
          drawBlob(context, blob, palette, blob.size + localBreath + syncedBreath, alphaScale);
        }
        for (const accent of accents) {
          drawAccent(context, accent, centerX, centerY, palette, time, alphaScale, delta, visual);
        }
      } else if (style === "scatter") {
        if (volumeRef.current > 0) {
          applyRadialAcceleration(scatterDots, centerX, centerY, volumeRef.current * 3 * delta * 60, 0.18);
        }
        tickDots(scatterDots, mouseRef.current, width, height, delta, visual.speed, 0, 0.91, 0.0001, true);
        renderScatter(context, scatterDots, palette, alphaScale);
      } else {
        if (volumeRef.current > 0) {
          applyRadialAcceleration(networkDots, centerX, centerY, volumeRef.current * 3 * delta * 60, 0.12);
        }
        tickDots(networkDots, mouseRef.current, width, height, delta, visual.speed, 0.006, 0.87, 0.0025, false);
        renderNetwork(context, networkDots, palette, alphaScale);
      }

      drawCore(context, centerX, centerY, palette, breathWave, thinkingWave, alphaScale, visual.coreScale);
      drawInteractionPulse(context, centerX, centerY, reactionRef.current, reactionStartedAtRef.current, timestamp);

      if (rippleSettingsRef.current.enabled) {
        const alive: Ripple[] = [];
        for (const r of rippleRef.current) {
          r.radius += 240 * delta; // 4px/frame at 60fps
          r.life -= 1.5 * delta; // 0.025/frame at 60fps → ~0.67s lifetime
          if (r.life > 0) {
            context.strokeStyle = `rgba(240, 200, 255, ${(r.life * 0.65).toFixed(3)})`;
            context.lineWidth = 1.5;
            context.beginPath();
            context.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
            context.stroke();
            alive.push(r);
          }
        }
        rippleRef.current = alive;
      }

      frame = window.requestAnimationFrame(draw);
    };

    frame = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [paused]);

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={(event) => {
        if (!rippleSettingsRef.current.enabled) return;
        const rect = event.currentTarget.getBoundingClientRect();
        rippleRef.current.push({
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
          radius: 10,
          life: 1,
        });
      }}
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        mouseRef.current = {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        };
      }}
      onPointerLeave={() => {
        mouseRef.current = { x: -1000, y: -1000 };
      }}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
    />
  );
}
