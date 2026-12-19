import { FillGradient, Text } from "pixi.js";

/** Display font for every piece of "designed" gold text (panel titles, Free Spins counter) — matches the Figma reference. Falls back to a generic rounded sans while the webfont loads. */
export const DISPLAY_FONT = `"Lilita One", "Arial Rounded MT Bold", sans-serif`;

/** Cream → gold → gold → cream vertical ramp sampled from the Figma text fill (four stops, not a plain two-color gradient). */
function goldGradient(): FillGradient {
  return new FillGradient({
    type: "linear",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    textureSpace: "local",
    colorStops: [
      { offset: 0, color: 0xf7eea8 },
      { offset: 0.44, color: 0xedb528 },
      { offset: 0.64, color: 0xeeb830 },
      { offset: 1, color: 0xfee19b },
    ],
  });
}

/** The embossed gold look (gradient fill, heavy black outline, soft drop shadow) as a reusable style object — stroke weight scales with font size so small labels (e.g. a Button's gold label) don't get swamped by a fixed-width outline. */
export function goldLabelStyle(fontSize: number): {
  fontFamily: string;
  fontSize: number;
  fill: FillGradient;
  stroke: { color: number; width: number };
  dropShadow: { color: number; alpha: number; blur: number; distance: number; angle: number };
} {
  return {
    fontFamily: DISPLAY_FONT,
    fontSize,
    fill: goldGradient(),
    stroke: { color: 0x000000, width: Math.max(2, fontSize * 0.28) },
    dropShadow: { color: 0x000000, alpha: 0.25, blur: 3, distance: 3, angle: Math.PI / 2 },
  };
}

/** Embossed gold display text — gradient fill, heavy black outline, soft drop shadow — as used for panel titles (BET/BALANCE/LAST WIN) and the Free Spins counter. */
export function createGoldText(text: string, fontSize: number): Text {
  const t = new Text({ text, style: goldLabelStyle(fontSize) });
  t.anchor.set(0.5);
  return t;
}

/** Plain readout text for dynamic numbers (balance/bet/win) sitting on a dark pill — same display font, no gradient/outline so it doesn't compete with the panel title above it. */
export function createValueText(text: string, fontSize: number, fill: number = 0xfff2d6): Text {
  const t = new Text({
    text,
    style: {
      fontFamily: DISPLAY_FONT,
      fontSize,
      fill,
      stroke: { color: 0x1a0f08, width: 3 },
    },
  });
  t.anchor.set(0.5);
  return t;
}
