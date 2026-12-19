/**
 * Fixed design-space layout, lifted 1:1 from the Figma reference ("Ludka", Frame 2, node 15:353)
 * via the Figma REST API — every number here is an exact coordinate from that file, not a guess.
 *
 * The whole screen is built once at this resolution and scaled/letterboxed as a single unit
 * (see responsive.ts's fitDesign) instead of each element recomputing its own position on
 * every resize — that per-element recomputation was the original source of elements drifting
 * out of alignment with each other.
 */
export const DESIGN_W = 1675;
export const DESIGN_H = 1213;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** board_frame.png's own placement — the big console art spanning the Heat gauge and the board together. */
export const MAIN_PANEL: Rect = { x: 52, y: 54, w: 1307, h: 932 };

/** Cutout inside MAIN_PANEL where the reel grid sits — measured directly from the art's pixels (no Figma node covers the live board). */
export const BOARD_WINDOW: Rect = { x: 364, y: 143, w: 900, h: 749 };

/** Cutout inside MAIN_PANEL for the Heat gauge — matches the Figma "BonusHeatBar"/"HEATx5" group exactly. */
export const HEAT_WINDOW: Rect = { x: 157, y: 156, w: 166, h: 636 };

/**
 * Suspense/ambient inner-glow area — the Figma "GlowArea" vector (Frame 2, node 22:4), fetched via
 * the REST API: absolute box {x:-623, y:-715.5, w:1174.5, h:797} minus Frame 2's own origin
 * (-741,-835). Spans almost the whole MAIN_PANEL (heat gauge + board together, inset ~66-70px on
 * every side) rather than just the board — it doesn't overlap the petal panels or side buttons at
 * all, confirming it's meant for the console as a whole. See render/InnerGlow.
 */
export const GLOW_AREA: Rect = { x: 118, y: 119.5, w: 1174.5, h: 797 };

/** Right-edge button stack — info/sound share one center x, turbo/spin share another (both ≈1503.5). */
export const INFO_BTN: Rect = { x: 1426, y: 68, w: 148, h: 150 };
export const SOUND_BTN: Rect = { x: 1431, y: 215, w: 145, h: 154 };
/** Turbo/Spin both sit 118px higher than their first pass — moved up in the Figma reference to leave room underneath Spin for the "HOLD TO / AUTO" caption (see AUTOPLAY_CAPTION_LINE1/2). */
export const TURBO_BTN: Rect = { x: 1432, y: 657, w: 143, h: 151 };
export const SPIN_BTN: Rect = { x: 1383, y: 814, w: 241, h: 246 };

/** "HOLD TO" / "AUTO" caption under Spin — Figma Frame 2, nodes 27:7/27:10 (two stacked lines, Lilita One 48, same gold-gradient fill as every other embossed label — see goldText.createGoldText). SpinPanel swaps the text to "TAP TO" / "STOP" while Autoplay is running. */
export const AUTOPLAY_CAPTION_LINE1: Rect = { x: 1384, y: 1066, w: 240, h: 55 };
export const AUTOPLAY_CAPTION_LINE2: Rect = { x: 1384, y: 1121, w: 240, h: 55 };
export const AUTOPLAY_CAPTION_FONT_SIZE = 48;

/** Shared size of the three bottom "petal" panels (Balance / Bet / Last Win) — one background art, reused. */
export const PETAL_W = 418;
export const PETAL_H = 265;

export const BALANCE_PANEL_POS = { x: 82, y: 948 };
export const LAST_WIN_PANEL_POS = { x: 502, y: 948 };
export const BET_PANEL_POS = { x: 920, y: 946 };

/**
 * Layout shared by all three petal panels, relative to each panel's own top-left — identical
 * across Balance/LastWin/Bet in the Figma file (confirmed by their relative offsets all landing
 * within a pixel or two of each other).
 */
export const PETAL_TITLE_CENTER = { x: 209, y: 69 };
export const PETAL_PILL_CENTER = { x: 209, y: 156 };
/** Balance/LastWin use the wide pill (value_pill.png); Bet uses the narrower value_pill_bet.png. */
export const PETAL_PILL_WIDE = { w: 293, h: 74 };
export const PETAL_PILL_NARROW = { w: 189, h: 73 };
/** Bet panel only — the −/+ steppers flank the narrow pill, all three vertically centered together. */
export const BET_MINUS_CENTER = { x: 80, y: 157 };
export const BET_PLUS_CENTER = { x: 338, y: 157 };
export const BET_STEPPER_BTN = 62;

/** FreeSpins banner group — deliberately extends above y=0 (peeking over the top of the frame), matching the reference. */
export const FREE_SPINS_BANNER: Rect = { x: 831, y: -109, w: 557, h: 417 };
/** Counter text center, relative to the banner's own top-left. */
export const FREE_SPINS_COUNTER_CENTER = { x: 417, y: 213.5 };
export const FREE_SPINS_COUNTER_FONT_SIZE = 70;

export const PANEL_TITLE_FONT_SIZE = 50;
export const VALUE_TEXT_FONT_SIZE = 32;
export const BET_VALUE_FONT_SIZE = 32;
