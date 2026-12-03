export interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  homeX: number;
  homeY: number;
}

export function applyRadialAcceleration(dots: Dot[], centerX: number, centerY: number, force: number, scale: number) {
  const amount = force * scale;
  for (const dot of dots) {
    const dx = dot.x - centerX;
    const dy = dot.y - centerY;
    const distance = Math.hypot(dx, dy) || 1;
    dot.vx += (dx / distance) * amount;
    dot.vy += (dy / distance) * amount;
  }
}

export function tickDots(
  dots: Dot[],
  mouse: { x: number; y: number },
  width: number,
  height: number,
  delta: number,
  speedScale: number,
  homeSpring: number,
  damping: number,
  centerPull: number,
  bounceEdges: boolean,
) {
  const cx = width / 2;
  const cy = height / 2;
  const t = delta * 60;
  for (const dot of dots) {
    dot.vx += (cx - dot.x) * centerPull * t;
    dot.vy += (cy - dot.y) * centerPull * t;
    if (homeSpring > 0) {
      dot.vx += (dot.homeX - dot.x) * homeSpring * t;
      dot.vy += (dot.homeY - dot.y) * homeSpring * t;
    }
    const rdx = dot.x - mouse.x;
    const rdy = dot.y - mouse.y;
    const rd = Math.hypot(rdx, rdy);
    if (rd > 0 && rd < 50) {
      const f = (1 - rd / 50) * 1.5 * t;
      dot.vx += (rdx / rd) * f;
      dot.vy += (rdy / rd) * f;
    }
    dot.vx *= Math.pow(damping, t);
    dot.vy *= Math.pow(damping, t);
    dot.x += dot.vx * speedScale * t;
    dot.y += dot.vy * speedScale * t;
    if (bounceEdges) {
      if (dot.x < 0) {
        dot.x = 0;
        dot.vx = Math.abs(dot.vx);
      } else if (dot.x > width) {
        dot.x = width;
        dot.vx = -Math.abs(dot.vx);
      }
      if (dot.y < 0) {
        dot.y = 0;
        dot.vy = Math.abs(dot.vy);
      } else if (dot.y > height) {
        dot.y = height;
        dot.vy = -Math.abs(dot.vy);
      }
    }
  }
}
