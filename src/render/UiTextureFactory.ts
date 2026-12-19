import { Assets, type Texture } from "pixi.js";

/**
 * Optional UI art, loaded from public/assets/ui/. Every entry is `null` when its file is
 * missing, so each piece can be dropped in independently — callers fall back to the current
 * procedural look (flat color / Graphics pill) for anything still `null`.
 */
export interface UiTextures {
  /** Fullscreen backdrop. Any resolution — scaled to cover the viewport. */
  background: Texture | null;
  /**
   * One combined frame image spanning the Heat gauge and the board together, sharing one
   * decorative border — rendered as a single sprite over both at its exact Figma size
   * (see designLayout.MAIN_PANEL).
   */
  boardFrame: Texture | null;
  /** Single cell backdrop, square (e.g. 200×200) — scaled to fit one board cell. */
  cellBg: Texture | null;
  /** Shared decorative backdrop behind Balance/Win/Bet — stretched to fit each panel's own content bounds. */
  panelBg: Texture | null;
  /** Dark value-readout pill behind the Balance/Win numbers. */
  valuePill: Texture | null;
  /** Wider value-readout pill behind the bet amount, sized to sit between the −/+ buttons. */
  valuePillBet: Texture | null;
  /**
   * Five colour-ramp tiles for the base-game Heat gauge's discrete segments — index 0 is the
   * coolest (dim ember, bottom of the stack), index 4 the hottest (white-hot, top). The gauge
   * has more than 5 levels, so segments are mapped onto these 5 tiles by nearest position
   * rather than 1:1.
   */
  heatSegments: readonly (Texture | null)[];
  /** Continuous gradient bar used for the Free Spins Heat gauge (uncapped ladder, no discrete segments). */
  heatContinuous: Texture | null;
  /** "FREE SPINS" banner art — the free-spins-remaining count is drawn as text over its blank right half. */
  freeSpinsBanner: Texture | null;
  /**
   * The suspense/ambient inner-glow shape — exported directly from the Figma "GlowArea" vector
   * (Frame 2, node 22:4): a plain solid fill matching designLayout.GLOW_AREA's exact aspect
   * ratio and rounded-corner shape. Rendered as-is (sized 1:1 to GLOW_AREA, no stretching) —
   * render/InnerGlow only ever tints and fades its alpha, never redraws the shape itself.
   */
  glowArea: Texture | null;
  buttons: {
    spin: Texture | null;
    betMinus: Texture | null;
    betPlus: Texture | null;
    turbo: Texture | null;
    turboActive: Texture | null;
    info: Texture | null;
    sound: Texture | null;
    soundMuted: Texture | null;
  };
}

/** Number of tryLoad(...) calls in loadUiTextures below — keep in sync if that list changes. Used by Game's preloader to size its progress bar. */
export const UI_TEXTURE_ASSET_COUNT = 22;

const UI_ASSET_URL = (path: string, ext: string = "png"): string => `${import.meta.env.BASE_URL}assets/ui/${path}.${ext}`;

async function tryLoad(path: string, ext: string = "png", onLoaded?: () => void): Promise<Texture | null> {
  try {
    return await Assets.load<Texture>(UI_ASSET_URL(path, ext));
  } catch {
    return null;
  } finally {
    onLoaded?.();
  }
}

/** Loads every optional UI art asset in parallel; any missing file resolves to `null` rather than rejecting. */
export async function loadUiTextures(onAssetLoaded?: () => void): Promise<UiTextures> {
  const [
    background,
    boardFrame,
    cellBg,
    panelBg,
    valuePill,
    valuePillBet,
    heatSegment1,
    heatSegment2,
    heatSegment3,
    heatSegment4,
    heatSegment5,
    heatContinuous,
    freeSpinsBanner,
    glowArea,
    spin,
    betMinus,
    betPlus,
    turbo,
    turboActive,
    info,
    sound,
    soundMuted,
  ] = await Promise.all([
    tryLoad("background", "jpg", onAssetLoaded),
    tryLoad("board_frame", "png", onAssetLoaded),
    tryLoad("cell_bg", "png", onAssetLoaded),
    tryLoad("panel_bg", "png", onAssetLoaded),
    tryLoad("value_pill", "png", onAssetLoaded),
    tryLoad("value_pill_bet", "png", onAssetLoaded),
    tryLoad("heat_segment_1", "png", onAssetLoaded),
    tryLoad("heat_segment_2", "png", onAssetLoaded),
    tryLoad("heat_segment_3", "png", onAssetLoaded),
    tryLoad("heat_segment_4", "png", onAssetLoaded),
    tryLoad("heat_segment_5", "png", onAssetLoaded),
    tryLoad("heat_continuous", "png", onAssetLoaded),
    tryLoad("free_spins_banner", "png", onAssetLoaded),
    tryLoad("glow_area", "png", onAssetLoaded),
    tryLoad("buttons/spin", "png", onAssetLoaded),
    tryLoad("buttons/bet_minus", "png", onAssetLoaded),
    tryLoad("buttons/bet_plus", "png", onAssetLoaded),
    tryLoad("buttons/turbo", "png", onAssetLoaded),
    tryLoad("buttons/turbo_active", "png", onAssetLoaded),
    tryLoad("buttons/info", "png", onAssetLoaded),
    tryLoad("buttons/sound", "png", onAssetLoaded),
    tryLoad("buttons/sound_muted", "png", onAssetLoaded),
  ]);

  return {
    background,
    boardFrame,
    cellBg,
    panelBg,
    valuePill,
    valuePillBet,
    heatSegments: [heatSegment1, heatSegment2, heatSegment3, heatSegment4, heatSegment5],
    heatContinuous,
    freeSpinsBanner,
    glowArea,
    buttons: { spin, betMinus, betPlus, turbo, turboActive, info, sound, soundMuted },
  };
}
