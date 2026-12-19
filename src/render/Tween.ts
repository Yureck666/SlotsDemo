import type { Application } from "pixi.js";

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

/** Springy scale-in: overshoots past 1 a couple of times before settling — Penner's easeOutElastic. */
export const easeOutElastic = (t: number): number => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c4 = (2 * Math.PI) / 3;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
};

export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** Samples a colour ramp at t∈[0,1], interpolating linearly between its surrounding stops. */
export function sampleRamp(ramp: readonly number[], t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  const span = clamped * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(span));
  return lerpColor(ramp[i], ramp[i + 1], span - i);
}

/** Mixes a colour toward white — handy for a glow core that should stay "practically white" while still hinting at its hue. */
export function nearWhite(color: number, amount = 0.82): number {
  return lerpColor(color, 0xffffff, amount);
}

/**
 * Runs onUpdate(t) every app tick for `duration` ms, t sweeping 0→1 — the one tween primitive
 * shared by BoardView, BigWinOverlay and HeatGauge (each used to carry its own copy). `isSkipped`,
 * if given and it ever returns true, jumps straight to t=1 and resolves on the next tick — mirrors
 * each caller's own skip-to-end convention (BoardView.requestSkip / BigWinOverlay's tap-to-skip).
 */
export function tween(
  app: Application,
  duration: number,
  onUpdate: (t: number) => void,
  isSkipped?: () => boolean,
): Promise<void> {
  return new Promise((resolve) => {
    if (duration <= 0) {
      onUpdate(1);
      resolve();
      return;
    }
    let elapsed = 0;
    const tick = (): void => {
      if (isSkipped?.()) {
        onUpdate(1);
        app.ticker.remove(tick);
        resolve();
        return;
      }
      elapsed += app.ticker.deltaMS;
      const t = Math.min(1, elapsed / duration);
      onUpdate(t);
      if (t >= 1) {
        app.ticker.remove(tick);
        resolve();
      }
    };
    app.ticker.add(tick);
  });
}
