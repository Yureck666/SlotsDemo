import { DESIGN_H, DESIGN_W } from "./designLayout";

export interface DesignFit {
  scale: number;
  x: number;
  y: number;
}

/**
 * Letterbox-fits the fixed design canvas (see designLayout.ts) into the actual screen: uniform
 * scale so the whole design is visible, centered in whatever space is left over on the other
 * axis. Everything inside the design (board, Heat gauge, buttons, panels) keeps the exact
 * relative positions baked in at build time — only this single transform changes on resize,
 * so nothing can drift out of alignment with anything else.
 */
export function fitDesign(screenW: number, screenH: number): DesignFit {
  const scale = Math.min(screenW / DESIGN_W, screenH / DESIGN_H);
  const x = (screenW - DESIGN_W * scale) / 2;
  const y = (screenH - DESIGN_H * scale) / 2;
  return { scale, x, y };
}
