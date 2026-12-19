import type { SymbolDef, SymbolId } from "@/config/symbols";

/** Builds a weighted random picker over the given symbol pool. */
export function createWeightedPicker(symbols: readonly SymbolDef[]): () => SymbolId {
  const total = symbols.reduce((sum, def) => sum + def.weight, 0);

  return () => {
    let r = Math.random() * total;
    for (const def of symbols) {
      if (r < def.weight) return def.id;
      r -= def.weight;
    }
    return symbols[symbols.length - 1].id;
  };
}
