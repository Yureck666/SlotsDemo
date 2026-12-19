import type { Cell, Grid } from "./grid";
import type { SymbolId } from "@/config/symbols";

export interface ClusterComponent {
  symbol: SymbolId;
  cells: Cell[];
}

/**
 * Finds every group of ≥minSize same-symbol cells connected by shared edges
 * (no diagonals), via flood fill over the whole board in a single pass.
 */
export function findClusters(grid: Grid, minSize: number): ClusterComponent[] {
  const cols = grid.length;
  const rows = grid[0]?.length ?? 0;
  const visited: boolean[][] = Array.from({ length: cols }, () => new Array<boolean>(rows).fill(false));
  const clusters: ClusterComponent[] = [];

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      if (visited[col][row]) continue;
      visited[col][row] = true;

      const symbol = grid[col][row];
      const stack: Cell[] = [{ col, row }];
      const cells: Cell[] = [];

      while (stack.length > 0) {
        const cell = stack.pop()!;
        cells.push(cell);

        const neighbors: Cell[] = [
          { col: cell.col - 1, row: cell.row },
          { col: cell.col + 1, row: cell.row },
          { col: cell.col, row: cell.row - 1 },
          { col: cell.col, row: cell.row + 1 },
        ];

        for (const n of neighbors) {
          if (n.col < 0 || n.col >= cols || n.row < 0 || n.row >= rows) continue;
          if (visited[n.col][n.row]) continue;
          if (grid[n.col][n.row] !== symbol) continue;
          visited[n.col][n.row] = true;
          stack.push(n);
        }
      }

      if (cells.length >= minSize) {
        clusters.push({ symbol, cells });
      }
    }
  }

  return clusters;
}
