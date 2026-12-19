/** Heat ceiling during Free Spins — base-game cap is HEAT_CAP_BASE (board.ts); this one never resets between spins. */
export const HEAT_CAP_FREE_SPINS = 50;

/**
 * 4+ keys landing during a Free Spins round adds this many spins, regardless of exact count above the threshold.
 * Matches the base-game trigger minimum (symbols.ts) on purpose: keys never clear during a round and cascades
 * keep refilling the board, so counts climb well past a single fresh grid's odds — at the old threshold of 3
 * this created a supercritical retrigger loop (Monte Carlo: ~96 rounds/trigger on average, >9000% RTP). 4 keeps
 * the expected extra spins per round comfortably below 1, so sessions converge (verified: ~10.7 rounds/trigger).
 */
export const RETRIGGER_MIN_KEYS = 4;
export const RETRIGGER_BONUS_SPINS = 5;

/** Bonus ends early once its running total reaches this many × bet. */
export const BONUS_WIN_CAP_MULTIPLIER = 5000;

/** Free Spins awarded by key count landed on the triggering base-game spin — starting values, under tuning. */
const FREE_SPINS_BY_KEY_COUNT: Readonly<Record<number, number>> = { 4: 10, 5: 12, 6: 15 };

/** Spins awarded for a given key count on the board (0 if below the minimum trigger of 4). */
export function freeSpinsForKeyCount(count: number): number {
  if (count >= 6) return FREE_SPINS_BY_KEY_COUNT[6];
  return FREE_SPINS_BY_KEY_COUNT[count] ?? 0;
}
