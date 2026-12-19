import type { SymbolId } from "@/config/symbols";

export interface Cell {
  col: number;
  row: number;
}

/** grid[col][row] — row 0 is the top of the board, row (rows-1) is the bottom. */
export type Grid = SymbolId[][];

export function createGrid(cols: number, rows: number, pick: () => SymbolId): Grid {
  return Array.from({ length: cols }, () => Array.from({ length: rows }, () => pick()));
}

export function cloneGrid(grid: Grid): Grid {
  return grid.map((column) => [...column]);
}

/** Counts how many cells on the board currently hold the given symbol (e.g. scatter keys). */
export function countSymbol(grid: Grid, symbol: SymbolId): number {
  let count = 0;
  for (const column of grid) {
    for (const cell of column) {
      if (cell === symbol) count++;
    }
  }
  return count;
}

/**
 * Removes the given cells, drops surviving symbols to the bottom of their
 * column (preserving relative order) and pours new symbols in from the top
 * to fill the gaps — matches the "explode → drop → refill" cycle in the spec.
 */
export function applyGravityAndRefill(grid: Grid, removed: readonly Cell[], pick: () => SymbolId): Grid {
  const removedRowsByCol = new Map<number, Set<number>>();
  for (const { col, row } of removed) {
    let rows = removedRowsByCol.get(col);
    if (!rows) {
      rows = new Set();
      removedRowsByCol.set(col, rows);
    }
    rows.add(row);
  }

  const rowCount = grid[0]?.length ?? 0;

  return grid.map((column, col) => {
    const removedRows = removedRowsByCol.get(col);
    const survivors = removedRows ? column.filter((_, row) => !removedRows.has(row)) : [...column];
    const numNew = rowCount - survivors.length;
    const newSymbols = Array.from({ length: numNew }, () => pick());
    return [...newSymbols, ...survivors];
  });
}
