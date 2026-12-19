export type SymbolId =
  | "coal"
  | "iron"
  | "copper"
  | "silver"
  | "emerald"
  | "sapphire"
  | "ruby"
  | "key";

export interface SymbolDef {
  id: SymbolId;
  /** Short code drawn on the procedural placeholder art. */
  label: string;
  name: string;
  /** Base fill color for the placeholder gem texture. */
  color: number;
  /** Relative frequency weight on the board. */
  weight: number;
  /**
   * Payout multipliers (× bet) for cluster size tiers: 5-6, 7-8, 9-10, 11-13, 14+.
   * Tuned jointly with the `key` weight and `RETRIGGER_MIN_KEYS` (bonus.ts) via Monte
   * Carlo (6M spins) for a 96% combined RTP across base game + Free Spins: total RTP
   * 95.9% (base 80.5% + Free Spins 15.4%), base hit frequency 28%, FS trigger ~1-in-136
   * spins, avg FS win per trigger ~21x bet, max observed 388x.
   */
  payouts: readonly [number, number, number, number, number];
}

export const SYMBOLS: readonly SymbolDef[] = [
  { id: "coal", label: "C", name: "Coal", color: 0x5b5a57, weight: 24, payouts: [1.09, 2.17, 4.34, 8.67, 21.7] },
  { id: "iron", label: "Fe", name: "Iron", color: 0x9aa0ab, weight: 20, payouts: [1.36, 2.71, 5.42, 10.85, 27.12] },
  { id: "copper", label: "Cu", name: "Copper", color: 0xc1702f, weight: 18, payouts: [1.63, 3.25, 6.51, 13.56, 32.54] },
  { id: "silver", label: "Ag", name: "Silver", color: 0xd7dbe0, weight: 16, payouts: [2.17, 4.34, 8.67, 18.98, 43.39] },
  { id: "emerald", label: "Em", name: "Emerald", color: 0x1fa363, weight: 10, payouts: [3.25, 6.51, 16.27, 37.97, 81.37] },
  { id: "sapphire", label: "Sa", name: "Sapphire", color: 0x2e6fdb, weight: 7, payouts: [5.42, 10.85, 27.12, 65.1, 162.74] },
  { id: "ruby", label: "Ru", name: "Ruby", color: 0xd92e48, weight: 5, payouts: [8.14, 16.27, 43.39, 108.49, 271.23] },
  // Scatter — never part of a cluster payout (spinEngine filters it out before payout/removal), so its
  // `payouts` tuple is unused. Weight tuned (Monte Carlo) alongside RETRIGGER_MIN_KEYS=4 (bonus.ts) so the
  // base-spin trigger (≥4 keys on the settled board) lands roughly once every 136 spins — see payouts doc above.
  { id: "key", label: "K", name: "Key", color: 0xf2c14e, weight: 2.5, payouts: [0, 0, 0, 0, 0] },
] as const;

/** Scatter symbol id — "Vault Key": never pays as a cluster, never removed by cascades, triggers Free Spins. */
export const SCATTER_ID: SymbolId = "key";

export const SYMBOL_BY_ID: Record<SymbolId, SymbolDef> = Object.fromEntries(
  SYMBOLS.map((s) => [s.id, s]),
) as Record<SymbolId, SymbolDef>;
