import { DOMAdapter, ImageSource, Texture } from "pixi.js";

const cache = new Map<number, Texture>();

/**
 * Bakes (once per distinct `innerRadiusFraction`, cached at module scope) a square vignette
 * texture — fully transparent out to `innerRadiusFraction` of the radius, then fading to opaque
 * white at the corners — shared by every effect that stretches it over its own target rect and
 * tints/sizes it per use (BoardView's flashHeatBoost, InnerGlow, BigWinOverlay's epic
 * colour-grade). A bigger `innerRadiusFraction` widens the fully-transparent centre before the
 * glow starts creeping in. Built from a raw canvas gradient rather than Pixi's `FillGradient`
 * radial mode: that mode pre-fills its whole backing texture with the *last* colour stop before
 * drawing the gradient on top, which flattens a gradient ending in an opaque stop (exactly what
 * an edge-bright vignette needs) into a solid fill instead of an actual gradient.
 */
export function getVignetteTexture(innerRadiusFraction = 0.25): Texture {
  const existing = cache.get(innerRadiusFraction);
  if (existing) return existing;
  const size = 256;
  const r = size / 2;
  const canvas = DOMAdapter.get().createCanvas(size, size);
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(r, r, r * innerRadiusFraction, r, r, r);
  gradient.addColorStop(0, "rgba(255,255,255,0)");
  gradient.addColorStop(1, "rgba(255,255,255,1)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new Texture({ source: new ImageSource({ resource: canvas }) });
  cache.set(innerRadiusFraction, texture);
  return texture;
}
