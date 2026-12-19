export type BigWinTier = "big" | "mega" | "epic";

/** Win thresholds (× bet) that trigger each celebration tier. */
export const BIG_WIN_THRESHOLDS: Readonly<Record<BigWinTier, number>> = {
  big: 15,
  mega: 50,
  epic: 200,
};

/** Highest tier whose threshold `totalMultiplier` (× bet) reaches, or null if below the Big Win floor. */
export function bigWinTierFor(totalMultiplier: number): BigWinTier | null {
  if (totalMultiplier >= BIG_WIN_THRESHOLDS.epic) return "epic";
  if (totalMultiplier >= BIG_WIN_THRESHOLDS.mega) return "mega";
  if (totalMultiplier >= BIG_WIN_THRESHOLDS.big) return "big";
  return null;
}
