import { SYMBOLS, SCATTER_ID, type SymbolId } from "@/config/symbols";
import { GRID_COLS, GRID_ROWS, CLUSTER_MIN_SIZE, HEAT_CAP_BASE } from "@/config/board";
import { HEAT_CAP_FREE_SPINS } from "@/config/bonus";
import { createWeightedPicker } from "./rng";
import { createGrid, cloneGrid, applyGravityAndRefill, type Grid, type Cell } from "./grid";
import { findClusters } from "./clusterFinder";
import { clusterPayout } from "./payout";

export interface ClusterResult {
  symbol: SymbolId;
  cells: Cell[];
  size: number;
  /** Payout (× bet) before the Heat multiplier. */
  payout: number;
}

export interface CascadeStep {
  /** Heat multiplier applied to this cascade's payout. */
  heatLevel: number;
  clusters: ClusterResult[];
  removedCells: Cell[];
  stepPayoutBeforeHeat: number;
  /** Payout (× bet) for this cascade, after the Heat multiplier. */
  stepPayout: number;
  /** Board state once this cascade's explosion + refill settles. */
  gridAfter: Grid;
}

export interface SpinResult {
  bet: number;
  initialGrid: Grid;
  cascades: CascadeStep[];
  /** Sum of all cascade payouts, as a multiplier of the bet. */
  totalMultiplier: number;
  totalWin: number;
  maxHeatReached: number;
  /** Heat level to carry into the next spin (Free Spins only — base game always restarts at ×1). */
  endHeat: number;
  /** Board state once the spin fully settles — last cascade's gridAfter, or initialGrid if nothing cleared. */
  finalGrid: Grid;
}

const pickSymbol = createWeightedPicker(SYMBOLS);

/** Weighted picker restricted to paying symbols — used wherever test code forces a cluster, so the forced
 *  blob can never land on the scatter key (which clusterFinder's caller filters out, making it invisible
 *  to payout/removal and silently defeating the "guaranteed win" the forcing is supposed to produce). */
const pickClusterSymbol = createWeightedPicker(SYMBOLS.filter((s) => s.id !== SCATTER_ID));

/** Decorative random board for idle display before the first spin — not part of real gameplay. */
export function createIdleGrid(): Grid {
  return createGrid(GRID_COLS, GRID_ROWS, pickSymbol);
}

/**
 * Grows a random connected (4-directionally adjacent) blob of `count` cells
 * starting from a random cell, so forcing them all to one symbol is
 * guaranteed to register as a single cluster of at least that size.
 */
function pickConnectedCells(count: number): Cell[] {
  const cells: Cell[] = [{ col: Math.floor(Math.random() * GRID_COLS), row: Math.floor(Math.random() * GRID_ROWS) }];
  const seen = new Set<string>([`${cells[0].col},${cells[0].row}`]);

  while (cells.length < count) {
    const candidates = new Map<string, Cell>();
    for (const base of cells) {
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nc = base.col + dc;
        const nr = base.row + dr;
        if (nc < 0 || nc >= GRID_COLS || nr < 0 || nr >= GRID_ROWS) continue;
        const key = `${nc},${nr}`;
        if (!seen.has(key)) candidates.set(key, { col: nc, row: nr });
      }
    }
    const pool = Array.from(candidates.values());
    const next = pool[Math.floor(Math.random() * pool.length)];
    cells.push(next);
    seen.add(`${next.col},${next.row}`);
  }

  return cells;
}

/** Test-only board: a random grid with one symbol forced onto a connected blob, guaranteeing a winning cluster. */
function createForcedWinGrid(): Grid {
  const grid = createGrid(GRID_COLS, GRID_ROWS, pickSymbol);
  const symbol = pickClusterSymbol();
  for (const { col, row } of pickConnectedCells(CLUSTER_MIN_SIZE)) {
    grid[col][row] = symbol;
  }
  return grid;
}

/**
 * Same growth as `pickConnectedCells`, but confined to a given set of candidate cells — used to force a
 * cluster only onto tiles that just poured in from a refill, never onto ones already settled/shown.
 */
function pickConnectedCellsWithin(count: number, allowed: ReadonlySet<string>, start: Cell): Cell[] {
  const cells: Cell[] = [start];
  const seen = new Set<string>([`${start.col},${start.row}`]);

  while (cells.length < count) {
    const candidates = new Map<string, Cell>();
    for (const base of cells) {
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nc = base.col + dc;
        const nr = base.row + dr;
        const key = `${nc},${nr}`;
        if (!allowed.has(key) || seen.has(key)) continue;
        candidates.set(key, { col: nc, row: nr });
      }
    }
    const pool = Array.from(candidates.values());
    if (pool.length === 0) break;
    const next = pool[Math.floor(Math.random() * pool.length)];
    cells.push(next);
    seen.add(`${next.col},${next.row}`);
  }

  return cells;
}

/**
 * Test-only: forces a winning cluster onto the tiles a cascade step just poured in via gravity/refill —
 * never onto tiles the player already saw land. Anchored to one cluster's column span, whose refilled
 * cells are guaranteed both plentiful enough (≥ that cluster's own size) and contiguously connected
 * (a 4-connected cluster can't skip a column, so every column it touched got at least one freed cell,
 * and freed cells always start at row 0 — so adjacent touched columns are connected through that row).
 */
function forceClusterOntoFreshCells(grid: Grid, clusters: readonly ClusterResult[], removedCells: readonly Cell[]): void {
  const freedCountByCol = new Map<number, number>();
  for (const { col } of removedCells) freedCountByCol.set(col, (freedCountByCol.get(col) ?? 0) + 1);

  const anchor = clusters[0];
  const footprintCols = Array.from(new Set(anchor.cells.map((c) => c.col)));

  const allowed = new Set<string>();
  for (const col of footprintCols) {
    const freedCount = freedCountByCol.get(col) ?? 0;
    for (let row = 0; row < freedCount; row++) allowed.add(`${col},${row}`);
  }

  const symbol = pickClusterSymbol();
  for (const { col, row } of pickConnectedCellsWithin(CLUSTER_MIN_SIZE, allowed, { col: footprintCols[0], row: 0 })) {
    grid[col][row] = symbol;
  }
}

/** Test-only board: a random grid with 4 scatter keys forced onto distinct cells, guaranteeing a Free Spins trigger. */
function createForcedBonusGrid(): Grid {
  const grid = createGrid(GRID_COLS, GRID_ROWS, pickSymbol);
  const seen = new Set<string>();
  while (seen.size < 4) {
    const col = Math.floor(Math.random() * GRID_COLS);
    const row = Math.floor(Math.random() * GRID_ROWS);
    const key = `${col},${row}`;
    if (seen.has(key)) continue;
    seen.add(key);
    grid[col][row] = SCATTER_ID;
  }
  return grid;
}

/**
 * Shared cascade loop: resolves clusters, pays them out, drops/refills, and repeats until the board settles.
 * `initialHeat`/`heatCap` are parametrized so Free Spins can carry Heat across spins (cap ×50, never reset)
 * while the base game always starts at ×1 and caps at ×6.
 * `forceUntilHeat`, if set, injects a guaranteed winning cluster onto the board on every step while
 * `heat` is still below it — test-only, used to drive a spin all the way up to max Heat on demand.
 */
function runCascades(bet: number, grid: Grid, initialHeat: number, heatCap: number, forceUntilHeat?: number): SpinResult {
  const initialGrid = cloneGrid(grid);

  let heat = initialHeat;
  let maxHeat = initialHeat;
  let totalMultiplier = 0;
  let forcedAtCap = false;
  const cascades: CascadeStep[] = [];

  while (true) {
    // Scatter keys form connected groups like any other symbol, but they never pay out and never explode —
    // filtering them here is what makes them "survive" cascades (gravity/refill only clears removedCells).
    const components = findClusters(grid, CLUSTER_MIN_SIZE).filter((c) => c.symbol !== SCATTER_ID);
    if (components.length === 0) break;

    const clusters: ClusterResult[] = components.map((c) => ({
      symbol: c.symbol,
      cells: c.cells,
      size: c.cells.length,
      payout: clusterPayout(c.symbol, c.cells.length),
    }));

    const stepPayoutBeforeHeat = clusters.reduce((sum, c) => sum + c.payout, 0);
    const stepPayout = stepPayoutBeforeHeat * heat;
    totalMultiplier += stepPayout;
    maxHeat = Math.max(maxHeat, heat);

    const removedCells = clusters.flatMap((c) => c.cells);
    grid = applyGravityAndRefill(grid, removedCells, pickSymbol);

    const nextHeat = Math.min(heat + 1, heatCap);

    // Keep forcing through the step where heat first reaches the cap too (once), otherwise the
    // cap-level step never gets a guaranteed cluster and maxHeatReached tops out one short of it.
    // Forced onto THIS step's own freshly-refilled cells (not yet shown to the player) so next
    // iteration's cluster detection matches exactly what's about to be animated — never retroactively
    // changing tiles already settled on screen into a "cluster" that wasn't really there.
    if (forceUntilHeat !== undefined && (nextHeat < forceUntilHeat || (nextHeat === forceUntilHeat && !forcedAtCap))) {
      forceClusterOntoFreshCells(grid, clusters, removedCells);
      if (nextHeat === forceUntilHeat) forcedAtCap = true;
    }

    cascades.push({
      heatLevel: heat,
      clusters,
      removedCells,
      stepPayoutBeforeHeat,
      stepPayout,
      gridAfter: cloneGrid(grid),
    });

    heat = nextHeat;
  }

  return {
    bet,
    initialGrid,
    cascades,
    totalMultiplier,
    totalWin: totalMultiplier * bet,
    maxHeatReached: maxHeat,
    endHeat: heat,
    finalGrid: cascades.length > 0 ? cascades[cascades.length - 1].gridAfter : initialGrid,
  };
}

/** Runs one full base-game spin — fill, cascades, Heat growth (×1, capped ×6) — and returns every step for later playback. */
export function simulateSpin(bet: number): SpinResult {
  return runCascades(bet, createGrid(GRID_COLS, GRID_ROWS, pickSymbol), 1, HEAT_CAP_BASE);
}

/** Runs one Free Spins round: fresh board, but Heat carries in from `initialHeat` and caps at ×50 instead of ×6. */
export function simulateFreeSpinRound(bet: number, initialHeat: number): SpinResult {
  return runCascades(bet, createGrid(GRID_COLS, GRID_ROWS, pickSymbol), initialHeat, HEAT_CAP_FREE_SPINS);
}

/** Test-only spin that guarantees at least one winning cluster on the initial board — for exercising cascade/payout flow on demand. */
export function simulateForcedSpin(bet: number): SpinResult {
  return runCascades(bet, createForcedWinGrid(), 1, HEAT_CAP_BASE);
}

/** Test-only spin that guarantees ≥4 scatter keys on the initial board — for exercising the Free Spins trigger/flow on demand. */
export function simulateForcedBonusSpin(bet: number): SpinResult {
  return runCascades(bet, createForcedBonusGrid(), 1, HEAT_CAP_BASE);
}

/** Test-only spin that forces a winning cluster on every cascade until Heat hits its base-game cap (×6) — for exercising max-Heat payouts on demand. */
export function simulateForcedMaxHeatSpin(bet: number): SpinResult {
  return runCascades(bet, createForcedWinGrid(), 1, HEAT_CAP_BASE, HEAT_CAP_BASE);
}
