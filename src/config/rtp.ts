/**
 * Theoretical return figures from the same Monte Carlo run documented in symbols.ts's `payouts`
 * comment (6M spins) — pulled out as named constants so the Paytable's "GAME INFO" page reads
 * live values instead of a second hand-copied set of numbers.
 */
export const RTP_TOTAL = 0.959;
export const RTP_BASE = 0.805;
export const RTP_FREE_SPINS = 0.154;
export const VOLATILITY = "High";
export const BASE_HIT_FREQUENCY = 0.28;
/** Roughly 1 Free Spins trigger every this many base-game spins. */
export const FREE_SPINS_TRIGGER_RATE = 136;
export const MAX_OBSERVED_WIN_MULTIPLIER = 388;
