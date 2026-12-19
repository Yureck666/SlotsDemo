import { SYMBOL_BY_ID, type SymbolId } from "@/config/symbols";

/** Tier boundaries from the spec's paytable: 5-6, 7-8, 9-10, 11-13, 14+. */
export function tierIndexForSize(size: number): number {
  if (size <= 6) return 0;
  if (size <= 8) return 1;
  if (size <= 10) return 2;
  if (size <= 13) return 3;
  return 4;
}

/** Base payout (× bet) for a cluster, before the Heat multiplier is applied. */
export function clusterPayout(symbol: SymbolId, size: number): number {
  return SYMBOL_BY_ID[symbol].payouts[tierIndexForSize(size)];
}
