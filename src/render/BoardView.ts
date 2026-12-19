import { Container, DOMAdapter, FillGradient, Graphics, ImageSource, Sprite, Text, Texture, type Application } from "pixi.js";
import { GRID_COLS, GRID_ROWS } from "@/config/board";
import { SCATTER_ID, SYMBOL_BY_ID, type SymbolId } from "@/config/symbols";
import { RETRIGGER_MIN_KEYS } from "@/config/bonus";
import type { Grid } from "@/engine/grid";
import type { CascadeStep, ClusterResult } from "@/engine/spinEngine";
import { sound } from "@/audio/SoundManager";
import { easeOutCubic, easeOutElastic, nearWhite, sampleRamp, tween } from "@/render/Tween";

export interface AnimTiming {
  /** How long the first (leftmost) column spins before it's allowed to stop, in ms. */
  spinDuration: number;
  /** Extra ms added per column before it may stop — creates the left-to-right stop sequence. */
  stopStagger: number;
  /** Scroll speed while a column is spinning, in cells per second. */
  spinCellsPerSecond: number;
  /** How long a column's elastic stop bounce (overshoot past rest, then settle) takes, in ms. */
  bounceDuration: number;
  dropDuration: number;
  /**
   * Wind-up: winning symbols flash and outline before they crack, in ms.
   * Kept at 3× stopStagger so the win-highlight beat is a fixed multiple of
   * the reel's stop cadence, not an independent number — see NORMAL_TIMING below.
   */
  highlightDuration: number;
  /** Impact: symbol pop + shatter into shards/crumb + sparks + shockwave, in ms. */
  explodeDuration: number;
  /** How long upward sparks fly before fading out, in ms — fires at the moment of impact. */
  sparkDuration: number;
  /** How long the board-shake "cushion" lasts after impact, in ms. */
  shakeDuration: number;
  /**
   * How long the payout popup stays on screen, in ms. Kept at 5× stopStagger
   * for the same reason as highlightDuration — a fixed multiple of the
   * reel's stop cadence rather than an independent number.
   */
  payoutPopupDuration: number;
}

const STOP_STAGGER_MS = 160;

const NORMAL_TIMING: AnimTiming = {
  spinDuration: 550,
  stopStagger: STOP_STAGGER_MS,
  spinCellsPerSecond: 16,
  bounceDuration: 260,
  dropDuration: 380,
  highlightDuration: STOP_STAGGER_MS * 3,
  explodeDuration: 480,
  sparkDuration: 300,
  shakeDuration: 160,
  payoutPopupDuration: STOP_STAGGER_MS * 5,
};

export function getAnimTiming(turbo: boolean): AnimTiming {
  if (!turbo) return NORMAL_TIMING;
  return {
    spinDuration: NORMAL_TIMING.spinDuration / 2,
    stopStagger: NORMAL_TIMING.stopStagger / 2,
    spinCellsPerSecond: NORMAL_TIMING.spinCellsPerSecond * 1.6,
    bounceDuration: NORMAL_TIMING.bounceDuration / 2,
    dropDuration: NORMAL_TIMING.dropDuration / 2,
    highlightDuration: NORMAL_TIMING.highlightDuration / 2,
    explodeDuration: NORMAL_TIMING.explodeDuration / 2,
    sparkDuration: NORMAL_TIMING.sparkDuration / 2,
    shakeDuration: NORMAL_TIMING.shakeDuration / 2,
    payoutPopupDuration: NORMAL_TIMING.payoutPopupDuration / 2,
  };
}

/** Symbols treated as "ore" for the shatter effect — they crumble into small debris instead of sharp shards. */
const ORE_SYMBOL_IDS = new Set<SymbolId>(["coal", "iron"]);

/** Symbols treated as "gems" — they get a glint pass (radial sheen + diagonal glare sweep) before they shatter. */
const GEM_SYMBOL_IDS = new Set<SymbolId>(["emerald", "sapphire", "ruby"]);

/** Cooling-metal colour ramp for ore impact particles: white-hot centre cooling through orange into ember-red. */
const HOT_METAL_RAMP: readonly number[] = [0xffffff, 0xfff1c2, 0xffb347, 0xff6a2e, 0xd9402e, 0x7a1f12];

/**
 * Picks the actual cluster cell closest to the cluster's centroid, rather
 * than the raw centroid itself — which can land in empty space for concave
 * cluster shapes. A "C"-shaped cluster, for instance, has its centroid in
 * the gap the letter curves around, not on any cell that's actually part of
 * the cluster; this snaps back to the nearest real cell instead.
 */
function clusterAnchorCell(cells: readonly { col: number; row: number }[]): { col: number; row: number } {
  const cx = cells.reduce((s, c) => s + c.col, 0) / cells.length;
  const cy = cells.reduce((s, c) => s + c.row, 0) / cells.length;
  let best = cells[0];
  let bestDist = Infinity;
  for (const cell of cells) {
    const dist = (cell.col - cx) ** 2 + (cell.row - cy) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = cell;
    }
  }
  return best;
}

/** Fraction of a cell a symbol sprite fills — the sprite's resting scale, never 1:1 with its source texture. */
const SYMBOL_FIT = 1;

/** How far past rest a column overshoots on its stop bounce, as a fraction of a cell. */
const BOUNCE_OVERSHOOT_FRACTION = 0.16;
/** Fraction of the bounce spent diving into the overshoot, before springing back up to rest. */
const BOUNCE_DOWN_FRACTION = 0.35;

/**
 * Extra rows a spinning column keeps queued above the visible board. These
 * are real extra sprites (not just a bigger wrap jump), so the column's
 * loop stays evenly spaced — a tile spends a moment sitting invisible above
 * the mask before it scrolls down into row 0, instead of popping straight
 * into the top row already inside the frame.
 */
const ENTRY_BUFFER_ROWS = 1;

/**
 * Once anticipation triggers (ms, at normal non-turbo speed), every still-spinning column's
 * stopAt is replaced outright with an absolute schedule counted from that moment: the next
 * column to stop gets ANTICIPATION_FIRST_GAP_MS, and every one after that is spaced out by
 * ANTICIPATION_GAP_MS from the one before it. Reel speed itself is never touched.
 */
const ANTICIPATION_FIRST_GAP_MS = 2000;
const ANTICIPATION_GAP_MS = 1000;

/** Renders the 6×5 board and plays back a precomputed SpinResult: pour-in, cluster highlight, explode, gravity. */
export class BoardView extends Container {
  private readonly app: Application;
  private readonly textures: Record<SymbolId, Texture>;
  /** Shared soft-edged glow dot used for every shatter/spark particle's core and halo — see ParticleTextureFactory. */
  private readonly glowTexture: Texture;
  private readonly symbolIds: SymbolId[];
  /** Optional cell backdrop art (public/assets/ui/cell_bg.png) — falls back to a procedural Graphics plate when null. */
  private readonly cellBgTexture: Texture | null;
  private readonly cellBgs: (Graphics | Sprite)[][] = [];
  private cellSprites: Sprite[][] = [];
  // Backgrounds and symbols live in their own layers (rather than being
  // interleaved per cell) so a symbol scrolling past a neighboring row's
  // background always renders on top of it, never dims behind it.
  private readonly bgLayer = new Container();
  // Sits between bgLayer and spriteLayer — for glow effects (key celebration, key-land pop) that
  // should peek out from *behind* the symbol sprite sitting on top of them, rather than washing
  // over it like fxLayer's shatter particles/popups do.
  private readonly fxBehindLayer = new Container();
  private readonly spriteLayer = new Container();
  // Bg + sprites are clipped to the board rect (reel wrap relies on it);
  // fx (shatter particles, payout popups) deliberately isn't, so bursts and
  // win text can spill past the board's edges instead of being cut off.
  private readonly clippedLayer = new Container();
  private readonly fxLayer = new Container();
  // Everything that can shake lives inside this inner layer, separate from
  // the mask below — shaking it offsets the board's contents while the
  // mask (sized to the unshaken board) stays put, clipping the shake at
  // the edges instead of visibly moving the whole frame.
  private readonly shakeLayer = new Container();
  private readonly boardMask = new Graphics();
  private cellSize = 100;
  private skipRequested = false;
  /** Lazily-baked, cached by getGemFrameTexture — see its doc comment for why it's hand-rolled. */
  private gemFrameTexture: Texture | null = null;
  /**
   * Called with true when anticipation starts its suspense window, false when it ends. Game.ts
   * wires this to the shared InnerGlow effect (designLayout.GLOW_AREA) — that glow spans the
   * whole console panel (heat gauge + board together), not just this board, so it isn't owned
   * here even though the trigger logic that drives it is.
   */
  onAnticipationGlow: (active: boolean) => void = () => {};

  constructor(app: Application, textures: Record<SymbolId, Texture>, glowTexture: Texture, cellBgTexture: Texture | null = null) {
    super();
    this.app = app;
    this.textures = textures;
    this.glowTexture = glowTexture;
    this.cellBgTexture = cellBgTexture;
    this.symbolIds = Object.keys(textures) as SymbolId[];

    for (let col = 0; col < GRID_COLS; col++) {
      this.cellBgs.push([]);
      this.cellSprites.push([]);
      for (let row = 0; row < GRID_ROWS; row++) {
        const bg: Graphics | Sprite = this.cellBgTexture ? new Sprite(this.cellBgTexture) : new Graphics();
        if (bg instanceof Sprite) bg.anchor.set(0.5);
        this.bgLayer.addChild(bg);
        this.cellBgs[col].push(bg);

        const sprite = new Sprite(this.textures.coal);
        sprite.anchor.set(0.5);
        this.spriteLayer.addChild(sprite);
        this.cellSprites[col].push(sprite);
      }
    }

    this.clippedLayer.addChild(this.bgLayer, this.fxBehindLayer, this.spriteLayer);
    this.shakeLayer.addChild(this.clippedLayer, this.fxLayer);
    this.addChild(this.shakeLayer);

    // The mask must be a child of `this` (not of shakeLayer) so its transform
    // tracks this container's own position/scale but stays put when
    // shakeLayer shakes. It's only applied to clippedLayer (bg + sprites),
    // not fxLayer, so shatter particles and payout popups aren't clipped at
    // the board's edges. Pixi skips a display object's own draw while it's
    // assigned as a mask, so it never shows up as a visible white rect —
    // don't also set `renderable = false` here, that disables the masking
    // itself (empty mask, nothing in the board renders at all).
    this.addChild(this.boardMask);
    this.clippedLayer.mask = this.boardMask;

    this.layout(this.cellSize);
  }

  get boardWidth(): number {
    return GRID_COLS * this.cellSize;
  }

  get boardHeight(): number {
    return GRID_ROWS * this.cellSize;
  }

  layout(cellSize: number): void {
    this.cellSize = cellSize;

    this.boardMask.clear();
    this.boardMask.rect(0, 0, this.boardWidth, this.boardHeight).fill(0xffffff);

    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        const bg = this.cellBgs[col][row];
        const pad = cellSize * 0.04;
        if (bg instanceof Sprite) {
          bg.width = cellSize - pad * 2;
          bg.height = cellSize - pad * 2;
          bg.x = col * cellSize + cellSize / 2;
          bg.y = row * cellSize + cellSize / 2;
        } else {
          bg.clear();
          bg.roundRect(col * cellSize + pad, row * cellSize + pad, cellSize - pad * 2, cellSize - pad * 2, cellSize * 0.1);
          bg.fill({ color: 0x1c1310, alpha: 0.65 });
        }

        const sprite = this.cellSprites[col][row];
        this.resetSpriteSize(sprite);
        sprite.x = col * cellSize + cellSize / 2;
        sprite.y = row * cellSize + cellSize / 2;
      }
    }
  }

  /** Scales a sprite back to its resting cell-fitted size — the baseline all animated scales must multiply, never replace. */
  private resetSpriteSize(sprite: Sprite): void {
    sprite.width = this.cellSize * SYMBOL_FIT;
    sprite.height = this.cellSize * SYMBOL_FIT;
  }

  /** Jumps the animation currently in flight straight to its resting state. */
  requestSkip(): void {
    this.skipRequested = true;
  }

  showGridInstant(grid: Grid): void {
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        const sprite = this.cellSprites[col][row];
        sprite.texture = this.textures[grid[col][row]];
        sprite.alpha = 1;
        this.resetSpriteSize(sprite);
        sprite.y = row * this.cellSize + this.cellSize / 2;
      }
    }
  }

  /**
   * All columns scroll continuously (current tiles slide down and wrap, never
   * just vanish) and stop one at a time, left to right, like a classic reel —
   * each column only locks in its final symbols once it wraps past the
   * bottom edge, which keeps the stop visually seamless (no backward jump).
   */
  async playInitialFill(grid: Grid, timing: AnimTiming): Promise<void> {
    this.skipRequested = false;
    sound.playSpinStart();

    const spinningCols = new Set<number>();
    for (let col = 0; col < GRID_COLS; col++) spinningCols.add(col);

    const stopAt = Array.from({ length: GRID_COLS }, (_, col) => timing.spinDuration + col * timing.stopStagger);
    const pxPerMs = (timing.spinCellsPerSecond * this.cellSize) / 1000;

    // Anticipation: the final board (`grid`) is already fully known up front, so as soon as enough
    // scatter keys have locked in among the columns that already stopped to make hitting the Free
    // Spins trigger plausible, the remaining columns just keep scrolling at their normal speed for
    // longer before they're allowed to stop — see startAnticipation/keysLockedSoFar below. Reel
    // speed itself is never touched: only `stopAt` (and, with it, totalWraps below) moves.
    const keysInGrid = Array.from({ length: GRID_COLS }, (_, col) => grid[col].filter((id) => id === SCATTER_ID).length);
    let keysLockedSoFar = 0;
    let anticipationActive = false;
    let anticipationT = 0;
    // Every key cell locked in among the columns that already stopped — grows as more columns
    // finalize, both before anticipation triggers (handed to startAnticipation in one go) and
    // during the anticipation window itself (joined live, see finalizeColumn below).
    const lockedKeyCells: { col: number; row: number }[] = [];
    interface KeyHighlight {
      root: Container;
      glow: Sprite;
      outline: Graphics;
    }
    const keyHighlights: KeyHighlight[] = [];
    const addKeyHighlight = (col: number, row: number): void => {
      const { x, y } = this.cellCenter(col, row);
      const half = (this.cellSize - this.cellSize * 0.08) / 2;

      const root = new Container();
      root.position.set(x, y);

      const glow = new Sprite(this.glowTexture);
      glow.anchor.set(0.5);
      glow.width = this.cellSize * 1.3;
      glow.height = this.cellSize * 1.3;
      glow.tint = 0xf2c14e;
      glow.blendMode = "add";
      glow.alpha = 0;
      root.addChild(glow);

      const outline = new Graphics();
      outline.roundRect(-half, -half, half * 2, half * 2, this.cellSize * 0.1).stroke({ width: this.cellSize * 0.05, color: 0xffe3a3, alpha: 1 });
      outline.alpha = 0;
      root.addChild(outline);

      this.fxLayer.addChild(root);
      keyHighlights.push({ root, glow, outline });
    };
    const anticipationPulseTick = (): void => {
      anticipationT += this.app.ticker.deltaMS / 1000;
      for (const { glow, outline } of keyHighlights) {
        outline.alpha = 0.55 + 0.45 * Math.sin(anticipationT * 6);
        glow.alpha = 0.35 + 0.3 * Math.sin(anticipationT * 6);
      }
    };
    const startAnticipation = (): void => {
      anticipationActive = true;
      // Scaled by the same turbo ratio as every other timing value (the two constants above are
      // normal-speed), so turbo mode doesn't make anticipation drag on disproportionately to the
      // rest of the spin.
      const turboRatio = timing.stopStagger / STOP_STAGGER_MS;
      const firstGap = ANTICIPATION_FIRST_GAP_MS * turboRatio;
      const gap = ANTICIPATION_GAP_MS * turboRatio;
      // Replaces each remaining column's stopAt outright with an absolute schedule counted from
      // right now, rather than adding on top of their original staggered values — the first
      // remaining column stops `firstGap` from this moment, and every one after that `gap` later
      // than the one before it.
      const remaining = Array.from(spinningCols).sort((a, b) => a - b);
      remaining.forEach((c, i) => {
        stopAt[c] = elapsed + firstGap + i * gap;
        // Speed never changes, so wrapPeriodMs is still the one constant it's always been —
        // this is the exact same formula totalWraps was built with up front, just re-run
        // against the new stopAt. Recomputing it is what keeps nextWrapTexture's "last
        // GRID_ROWS wraps before stop" pre-fill window landing on the column's actual (now
        // rescheduled) stop instead of the original one.
        totalWraps[c] = Math.ceil(stopAt[c] / wrapPeriodMs);
      });
      sound.playAnticipation();
      this.onAnticipationGlow(true);
      for (const { col, row } of lockedKeyCells) addKeyHighlight(col, row);
      this.app.ticker.add(anticipationPulseTick);
    };
    const stopAnticipation = (): void => {
      if (!anticipationActive) return;
      this.app.ticker.remove(anticipationPulseTick);
      for (const { root } of keyHighlights) this.removeAndDestroy(this.fxLayer, root);
      keyHighlights.length = 0;
      this.onAnticipationGlow(false);
    };
    // Sprites are spaced one cellSize apart and all move at the same speed,
    // so exactly one of them wraps back to the top every wrapPeriodMs.
    const wrapPeriodMs = this.cellSize / pxPerMs;
    const loopRows = GRID_ROWS + ENTRY_BUFFER_ROWS;

    // Each column scrolls as a loop of loopRows sprites: the GRID_ROWS
    // visible ones plus ENTRY_BUFFER_ROWS extra buffer sprites that start
    // above the mask. Because every sprite in the loop (buffer included)
    // keeps the same cellSize spacing, the loop never develops a gap — a
    // freshly-wrapped tile just spends a moment invisible in the buffer
    // zone before it scrolls down into row 0.
    const spinSprites: Sprite[][] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      const buffers: Sprite[] = [];
      for (let b = 1; b <= ENTRY_BUFFER_ROWS; b++) {
        const sprite = new Sprite(this.textures[this.randomSymbolId()]);
        sprite.anchor.set(0.5);
        this.resetSpriteSize(sprite);
        sprite.x = col * this.cellSize + this.cellSize / 2;
        sprite.y = rowCenterY(this.cellSize, -b);
        this.spriteLayer.addChild(sprite);
        buffers.push(sprite);
      }
      spinSprites.push([...buffers, ...this.cellSprites[col]]);
    }

    // Every column's incoming tiles are random filler except for the very
    // last GRID_ROWS wraps before it's due to stop — those are pre-filled
    // with that column's actual final symbols (in the order they'll settle
    // into rows), so the tiles visibly flying up into place right before a
    // stop are already the real result, not filler swapped out at the last
    // instant. The ENTRY_BUFFER_ROWS wraps right before those still land in
    // the buffer zone (not yet visible) by the time the column stops, so
    // they're left random.
    const totalWraps = stopAt.map((t) => Math.ceil(t / wrapPeriodMs));
    const wrapIndex = new Array(GRID_COLS).fill(0);
    const nextWrapTexture = (col: number): Texture => {
      const remaining = totalWraps[col] - wrapIndex[col];
      wrapIndex[col]++;
      if (remaining > ENTRY_BUFFER_ROWS && remaining <= ENTRY_BUFFER_ROWS + GRID_ROWS) {
        return this.textures[grid[col][remaining - 1 - ENTRY_BUFFER_ROWS]];
      }
      return this.textures[this.randomSymbolId()];
    };

    let elapsed = 0;
    const resolvers: Array<() => void> = [];
    const stopPromises: Promise<void>[] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      stopPromises.push(new Promise((resolve) => resolvers.push(resolve)));
    }

    const finalizeColumn = (col: number): void => {
      const sorted = spinSprites[col].slice().sort((a, b) => a.y - b.y);
      // The bottom GRID_ROWS sprites of the loop are the ones in view; the
      // top ENTRY_BUFFER_ROWS are still sitting invisible in the buffer
      // zone and are discarded now that the column has stopped.
      const visible = sorted.slice(ENTRY_BUFFER_ROWS);
      const discarded = sorted.slice(0, ENTRY_BUFFER_ROWS);
      for (const sprite of discarded) this.removeAndDestroy(this.spriteLayer, sprite);

      const values = grid[col];
      const fromY = visible.map((sprite) => sprite.y);
      const restY = visible.map((_, row) => rowCenterY(this.cellSize, row));
      const overshootY = restY.map((y) => y + this.cellSize * BOUNCE_OVERSHOOT_FRACTION);

      const colKeyCells: { col: number; row: number }[] = [];
      visible.forEach((sprite, row) => {
        sprite.texture = this.textures[values[row]];
        sprite.alpha = 1;
        this.resetSpriteSize(sprite);
        if (values[row] === SCATTER_ID) {
          this.playKeyLandEffect(sprite);
          colKeyCells.push({ col, row });
        }
      });
      this.cellSprites[col] = visible;
      spinningCols.delete(col);

      lockedKeyCells.push(...colKeyCells);
      keysLockedSoFar += keysInGrid[col];
      if (!anticipationActive && spinningCols.size > 0 && keysLockedSoFar >= RETRIGGER_MIN_KEYS - 1) {
        startAnticipation();
      } else if (anticipationActive) {
        // Anticipation was already running before this column stopped (it's triggered by an
        // earlier column) — any key this one just landed joins the highlight immediately,
        // rather than waiting for startAnticipation's one-time sweep over lockedKeyCells.
        for (const { col: c, row: r } of colKeyCells) addKeyHighlight(c, r);
      }

      sound.playReelStop();

      // Elastic stop: dive a bit past rest, then spring back up to it.
      void tween(this.app, timing.bounceDuration, (t) => {
        const diving = t < BOUNCE_DOWN_FRACTION;
        const local = diving ? t / BOUNCE_DOWN_FRACTION : (t - BOUNCE_DOWN_FRACTION) / (1 - BOUNCE_DOWN_FRACTION);
        const eased = easeOutCubic(local);
        visible.forEach((sprite, i) => {
          sprite.y = diving
            ? fromY[i] + (overshootY[i] - fromY[i]) * eased
            : overshootY[i] + (restY[i] - overshootY[i]) * eased;
        });
      }, () => this.skipRequested).then(resolvers[col]);
    };

    const scrollTick = (): void => {
      elapsed += this.app.ticker.deltaMS;

      if (this.skipRequested) {
        for (const col of Array.from(spinningCols)) finalizeColumn(col);
        this.app.ticker.remove(scrollTick);
        stopAnticipation();
        return;
      }

      const dy = pxPerMs * this.app.ticker.deltaMS;
      for (const col of spinningCols) {
        let wrapped = false;
        for (const sprite of spinSprites[col]) {
          sprite.y += dy;
          if (sprite.y - this.cellSize / 2 >= this.boardHeight) {
            sprite.y -= this.cellSize * loopRows;
            wrapped = true;
            sprite.texture = nextWrapTexture(col);
          }
        }
        if (wrapped && elapsed >= stopAt[col]) finalizeColumn(col);
      }

      if (spinningCols.size === 0) {
        this.app.ticker.remove(scrollTick);
        stopAnticipation();
      }
    };

    this.app.ticker.add(scrollTick);
    await Promise.all(stopPromises);
  }

  private randomSymbolId(): SymbolId {
    return this.symbolIds[Math.floor(Math.random() * this.symbolIds.length)];
  }

  async playCascade(step: CascadeStep, timing: AnimTiming): Promise<void> {
    const gemClusters = step.clusters.filter((c) => GEM_SYMBOL_IDS.has(c.symbol));
    const normalClusters = step.clusters.filter((c) => !GEM_SYMBOL_IDS.has(c.symbol));

    // Floating motes run on their own independent clock spanning from the
    // moment the gem's outline starts appearing (the start of
    // highlightClusters below) to the moment it starts fading back out
    // (80% through gemShineEffect's duration — see outlineFadeStart there)
    // — started here, alongside highlightClusters, rather than awaited.
    const moteAnimation =
      gemClusters.length > 0
        ? this.playGemMotes(gemClusters, timing.highlightDuration + 0.8 * timing.explodeDuration * 2)
        : null;

    const persistedOutlines = await this.highlightClusters(step, timing);

    if (gemClusters.length > 0) {
      // Gems get their glint pass first, and a plain group destroying in the
      // same step waits for it to finish rather than shattering alongside it.
      await this.gemShineEffect(gemClusters, timing, persistedOutlines);
      await this.shatterCells({ clusters: gemClusters, removedCells: gemClusters.flatMap((c) => c.cells), heatLevel: step.heatLevel }, timing);
      if (normalClusters.length > 0) {
        await this.shatterCells({ clusters: normalClusters, removedCells: normalClusters.flatMap((c) => c.cells), heatLevel: step.heatLevel }, timing);
      }
    } else {
      await this.shatterCells(step, timing);
    }

    if (moteAnimation) await moteAnimation;

    await this.collapseAndRefill(step, timing);
  }

  /**
   * Called alongside HeatGauge.celebrateLevelUp and Game's innerGlow.triggerHeatBoost whenever
   * Heat ticks up a level — just the shake kick on the level that maxes out the gauge. The actual
   * glow is the shared ambient InnerGlow (same element Free Spins pulses), not owned by the board.
   */
  flashHeatBoost(isMax: boolean): void {
    if (!isMax) return;
    const shakeAmp = this.cellSize * 0.05;
    void tween(this.app, 260, (t) => {
      const decay = 1 - t;
      this.shakeLayer.x = shakeAmp * decay * Math.sin(t * 40);
      this.shakeLayer.y = shakeAmp * decay * Math.cos(t * 29);
    }, () => this.skipRequested).then(() => this.shakeLayer.position.set(0, 0));
  }

  private cellCenter(col: number, row: number): { x: number; y: number } {
    return { x: col * this.cellSize + this.cellSize / 2, y: row * this.cellSize + this.cellSize / 2 };
  }

  /**
   * Step 1 — "wind-up": winning symbols flash white and glow with a bright
   * outline before they crack. Gem tiles' outlines are handed back instead
   * of being destroyed here — they stay lit through the gem's glint pass
   * (gemShineEffect) and are only cleared once that finishes.
   */
  private async highlightClusters(step: CascadeStep, timing: AnimTiming): Promise<Map<string, Graphics>> {
    const duration = timing.highlightDuration;
    sound.playWinTension(duration);
    const sprites = step.removedCells.map(({ col, row }) => this.cellSprites[col][row]);
    const bgs = step.removedCells.map(({ col, row }) => this.cellBgs[col][row]);

    for (const bg of bgs) bg.tint = 0xffd27a;

    const flashes = sprites.map((sprite) => {
      const flash = new Sprite(sprite.texture);
      flash.anchor.set(0.5);
      flash.position.set(sprite.x, sprite.y);
      flash.width = sprite.width;
      flash.height = sprite.height;
      flash.tint = 0xffffff;
      flash.blendMode = "add";
      flash.alpha = 0;
      this.fxLayer.addChild(flash);
      return flash;
    });

    const gemKeys = new Set<string>();
    const gemColorByKey = new Map<string, number>();
    for (const cluster of step.clusters) {
      if (!GEM_SYMBOL_IDS.has(cluster.symbol)) continue;
      const color = SYMBOL_BY_ID[cluster.symbol].color;
      for (const cell of cluster.cells) {
        const key = `${cell.col},${cell.row}`;
        gemKeys.add(key);
        gemColorByKey.set(key, color);
      }
    }

    const outlineByKey = new Map<string, Graphics>();
    const outlineIsGem: boolean[] = [];
    const outlines = step.removedCells.map(({ col, row }) => {
      const key = `${col},${row}`;
      // A gem's outline is tinted to its own colour (a touch lighter than
      // the glint's inner glow below) instead of the generic warm-white
      // used for plain symbols, so the frame visibly matches the gem.
      const gemColor = gemColorByKey.get(key);
      const strokeColor = gemColor !== undefined ? nearWhite(gemColor, 0.3) : 0xfff4d6;

      const outline = new Graphics();
      const { x, y } = this.cellCenter(col, row);
      const half = (this.cellSize - this.cellSize * 0.08) / 2;
      outline.roundRect(-half, -half, half * 2, half * 2, this.cellSize * 0.1);
      outline.stroke({ width: this.cellSize * 0.05, color: strokeColor, alpha: 1 });
      outline.position.set(x, y);
      outline.alpha = 0;
      this.fxLayer.addChild(outline);
      outlineByKey.set(key, outline);
      outlineIsGem.push(gemKeys.has(key));
      return outline;
    });

    const baseScales = sprites.map((s) => ({ x: s.scale.x, y: s.scale.y }));
    await tween(this.app, duration, (t) => {
      const pulse = Math.sin(t * Math.PI);
      // A gem's outline rises the same way but holds at full brightness
      // instead of fading back out — it stays lit straight into the glint
      // pass, with no dip in between, and only fades once that pass ends.
      const gemPulse = Math.sin(Math.min(t, 0.5) * Math.PI);
      sprites.forEach((sprite, i) => sprite.scale.set(baseScales[i].x * (1 + 0.12 * pulse), baseScales[i].y * (1 + 0.12 * pulse)));
      flashes.forEach((flash) => (flash.alpha = pulse * 0.85));
      outlines.forEach((outline, i) => (outline.alpha = outlineIsGem[i] ? gemPulse : pulse));
    }, () => this.skipRequested);

    for (const bg of bgs) bg.tint = 0xffffff;
    for (const flash of flashes) this.removeAndDestroy(this.fxLayer, flash);

    const persistedOutlines = new Map<string, Graphics>();
    for (const [key, outline] of outlineByKey) {
      if (gemKeys.has(key)) persistedOutlines.set(key, outline);
      else this.removeAndDestroy(this.fxLayer, outline);
    }
    return persistedOutlines;
  }

  private removeAndDestroy(container: Container, child: Container): void {
    container.removeChild(child);
    child.destroy({ children: true });
  }

  /**
   * Bakes (once, lazily) a square vignette texture — fully transparent at
   * the centre, opaque white reaching into the corners, with a diagonal
   * linear fade multiplied on top so one corner reads a touch more
   * transparent than the opposite one instead of a perfectly even ring —
   * used to tint a gem's frame glint. Built from a raw canvas gradient
   * rather than Pixi's `FillGradient` radial mode: that mode pre-fills its
   * whole backing texture with the *last* colour stop before drawing the
   * gradient on top (so untouched-by-the-gradient areas still read as
   * something sensible), which is invisible when that last stop is
   * transparent (as in ParticleTextureFactory's glow dot) but means a
   * gradient ending in an opaque stop — exactly what a "colour at the edge"
   * vignette needs — renders as a flat, fully opaque fill instead of a
   * gradient at all.
   */
  private getGemFrameTexture(): Texture {
    if (this.gemFrameTexture) return this.gemFrameTexture;
    const size = 128;
    const r = size / 2;
    const canvas = DOMAdapter.get().createCanvas(size, size);
    const ctx = canvas.getContext("2d")!;

    const radial = ctx.createRadialGradient(r, r, 0, r, r, r * Math.SQRT2);
    radial.addColorStop(0, "rgba(255,255,255,0)");
    radial.addColorStop(1, "rgba(255,255,255,1)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, size, size);

    // "destination-in" multiplies the existing (radial) alpha by this
    // gradient's alpha rather than painting over it, so the corner-to-
    // corner fade blends with the vignette instead of replacing it.
    ctx.globalCompositeOperation = "destination-in";
    const diagonal = ctx.createLinearGradient(0, 0, size, size);
    diagonal.addColorStop(0, "rgba(255,255,255,1)");
    diagonal.addColorStop(1, "rgba(255,255,255,0.65)");
    ctx.fillStyle = diagonal;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "source-over";

    this.gemFrameTexture = new Texture({ source: new ImageSource({ resource: canvas }) });
    return this.gemFrameTexture;
  }

  /**
   * Floating glow motes for gem tiles — same look as the shatter particles
   * (see makeGlowPiece) but gentle: each spawns right on the tile's square
   * border and drifts slowly outward, with its own staggered spawn time so
   * they keep trickling out instead of all popping in together. Runs on
   * its own clock, independent of (and not awaited by) highlightClusters
   * or gemShineEffect, so it can span both: see playCascade for how
   * `duration` is chosen to start with the outline's appearance and end
   * where its disappearance begins.
   */
  private async playGemMotes(clusters: readonly ClusterResult[], duration: number): Promise<void> {
    const half = (this.cellSize - this.cellSize * 0.08) / 2;

    interface Mote {
      root: Container;
      cx: number;
      cy: number;
      /** Direction from the tile centre the mote spawns on the border along, and keeps drifting outward along. */
      angle: number;
      /** Distance from centre to the tile's square border at `angle` — not a fixed radius, since a square's border isn't equidistant from its centre at every angle. */
      borderDist: number;
      /** Extra outward distance travelled over the mote's own life. */
      driftAmount: number;
      wobbleAmp: number;
      wobbleSpeed: number;
      wobblePhase: number;
      /** Point in [0,1) of `duration` this mote spawns at. */
      spawnT: number;
      /** Fraction of `duration` this mote is alive for, starting from `spawnT`. */
      lifeFrac: number;
    }

    const motes: Mote[] = [];
    // Kept comfortably under 1 together (0.45 + 0.5 max) so every mote's
    // fade-out finishes before `duration` itself ends.
    const spawnWindow = 0.45;

    for (const cluster of clusters) {
      const color = SYMBOL_BY_ID[cluster.symbol].color;
      for (const { col, row } of cluster.cells) {
        const { x, y } = this.cellCenter(col, row);
        const moteCount = (5 + Math.floor(Math.random() * 3)) * 8;
        for (let i = 0; i < moteCount; i++) {
          const angle = Math.random() * Math.PI * 2;
          // Distance from centre to the square's border along `angle` — a
          // plain fixed radius would cut across the middle of the tile at
          // diagonal angles instead of sitting on the actual border there.
          const borderDist = half / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
          const size = this.cellSize * (0.035 + Math.random() * 0.02);
          const { root: moteRoot } = this.makeGlowPiece(size, nearWhite(color), color);
          moteRoot.alpha = 0;
          this.fxLayer.addChild(moteRoot);
          motes.push({
            root: moteRoot,
            cx: x,
            cy: y,
            angle,
            borderDist,
            driftAmount: (half * (0.3 + Math.random() * 0.3)) / 3,
            wobbleAmp: half * (0.03 + Math.random() * 0.04),
            wobbleSpeed: 1.2 + Math.random() * 1.2,
            wobblePhase: Math.random() * Math.PI * 2,
            spawnT: Math.random() * spawnWindow,
            lifeFrac: 0.3 + Math.random() * 0.2,
          });
        }
      }
    }

    const moteMaxAlpha = 0.85;
    // Within its own life, a mote fades in quickly, holds, then fades back
    // out before it dies — independent of every other mote's timing.
    const moteFadeInFrac = 0.25;
    const moteFadeOutStart = 0.7;

    await tween(this.app, duration, (t) => {
      const elapsedMs = t * duration;
      motes.forEach((mote) => {
        if (t < mote.spawnT) {
          mote.root.alpha = 0;
          return;
        }
        const localT = Math.min(1, (t - mote.spawnT) / mote.lifeFrac);
        const localAlpha =
          localT < moteFadeInFrac
            ? localT / moteFadeInFrac
            : localT < moteFadeOutStart
              ? 1
              : Math.max(0, 1 - (localT - moteFadeOutStart) / (1 - moteFadeOutStart));

        // Radial position: starts right on the border and creeps further
        // out along the same direction over the mote's own life — plus a
        // small sideways wobble (perpendicular to that direction) so the
        // drift doesn't read as a perfectly straight line.
        const r = mote.borderDist + localT * mote.driftAmount;
        const wobble = Math.sin((elapsedMs / 1000) * mote.wobbleSpeed + mote.wobblePhase) * mote.wobbleAmp;
        const perpAngle = mote.angle + Math.PI / 2;
        mote.root.x = mote.cx + Math.cos(mote.angle) * r + Math.cos(perpAngle) * wobble;
        mote.root.y = mote.cy + Math.sin(mote.angle) * r + Math.sin(perpAngle) * wobble;
        mote.root.alpha = localAlpha * moteMaxAlpha;
      });
    }, () => this.skipRequested);

    for (const mote of motes) this.removeAndDestroy(this.fxLayer, mote.root);
  }

  /**
   * Step 1.5 (gems only) — "glint": between the wind-up flash and the shatter,
   * each gem tile gets a glint pass: a semi-transparent frame fades in on top
   * of it (radial gradient, transparent centre, gem colour at the edge) while
   * a soft-edged, semi-transparent highlight band sweeps once across it on
   * the diagonal. Runs for 2× explodeDuration — only once it finishes do the
   * gem tiles actually shatter, and any plain group due to clear in the same
   * step holds off shattering until this is done too.
   */
  private async gemShineEffect(
    clusters: readonly ClusterResult[],
    timing: AnimTiming,
    persistedOutlines: Map<string, Graphics>,
  ): Promise<void> {
    const duration = timing.explodeDuration * 2;
    sound.playGemShine();
    const half = (this.cellSize - this.cellSize * 0.08) / 2;
    const frameTexture = this.getGemFrameTexture();
    const frameMaxAlpha = 0.6;

    interface Glint {
      root: Container;
      frame: Sprite;
      stripe: Graphics;
      dirX: number;
      dirY: number;
      travel: number;
    }

    const glints: Glint[] = clusters.flatMap((cluster) => {
      const color = SYMBOL_BY_ID[cluster.symbol].color;
      return cluster.cells.map(({ col, row }) => {
        const { x, y } = this.cellCenter(col, row);

        const root = new Container();
        root.position.set(x, y);

        const mask = new Graphics();
        mask.roundRect(-half, -half, half * 2, half * 2, this.cellSize * 0.1).fill(0xffffff);
        root.addChild(mask);
        root.mask = mask;

        // Baked, transparent-centre vignette texture, tinted per gem colour
        // and stretched to the tile — see getGemFrameTexture for why this
        // can't be a Graphics fill using Pixi's built-in radial FillGradient.
        const frame = new Sprite(frameTexture);
        frame.anchor.set(0.5);
        frame.width = half * 2;
        frame.height = half * 2;
        frame.tint = color;
        frame.alpha = 0;
        root.addChild(frame);

        // A soft diagonal band (gradient across its own width) that sweeps
        // once from corner to corner, clipped to the tile by `mask` above.
        const bandWidth = half * 0.9;
        const bandLength = half * 5;
        const stripe = new Graphics();
        stripe.rect(-bandLength / 2, -bandWidth / 2, bandLength, bandWidth).fill({
          fill: new FillGradient({
            type: "linear",
            start: { x: 0, y: 0 },
            end: { x: 0, y: 1 },
            colorStops: [
              { offset: 0, color: "rgba(255,255,255,0)" },
              { offset: 0.5, color: "rgba(255,255,255,0.8)" },
              { offset: 1, color: "rgba(255,255,255,0)" },
            ],
          }),
        });
        stripe.rotation = -Math.PI / 4;
        stripe.alpha = 0;
        root.addChild(stripe);

        this.fxLayer.addChild(root);

        return { root, frame, stripe, dirX: Math.SQRT1_2, dirY: Math.SQRT1_2, travel: half * 3 };
      });
    });

    // The wind-up outline around each gem tile was kept alive (not
    // destroyed in highlightClusters) so it stays lit through the whole
    // glint pass below at full brightness, only fading out smoothly in
    // this pass's last stretch instead of cutting or jumping anywhere.
    const outlines = clusters.flatMap((cluster) =>
      cluster.cells
        .map(({ col, row }) => persistedOutlines.get(`${col},${row}`))
        .filter((outline): outline is Graphics => outline !== undefined),
    );
    const outlineFadeStart = 0.8;

    const frameInFrac = 0.35;
    await tween(this.app, duration, (t) => {
      const frameAlpha = easeOutCubic(Math.min(1, t / frameInFrac)) * frameMaxAlpha;
      const sweep = Math.sin(t * Math.PI);
      const outlineAlpha = t < outlineFadeStart ? 1 : 1 - (t - outlineFadeStart) / (1 - outlineFadeStart);
      glints.forEach(({ frame, stripe, dirX, dirY, travel }) => {
        frame.alpha = frameAlpha;
        stripe.alpha = sweep;
        stripe.position.set(dirX * travel * (t * 2 - 1), dirY * travel * (t * 2 - 1));
      });
      outlines.forEach((outline) => (outline.alpha = outlineAlpha));
    }, () => this.skipRequested);

    for (const { root } of glints) this.removeAndDestroy(this.fxLayer, root);

    for (const cluster of clusters) {
      for (const { col, row } of cluster.cells) {
        const key = `${col},${row}`;
        const outline = persistedOutlines.get(key);
        if (!outline) continue;
        this.removeAndDestroy(this.fxLayer, outline);
        persistedOutlines.delete(key);
      }
    }
  }

  /**
   * Builds one glowing particle: a soft-edged colour halo (additive blend,
   * blurred) behind a smaller near-white core, both cut from the same
   * soft-circle texture and recoloured via `.tint` (cheap — no geometry
   * rebuild) so ore pieces can shift colour every frame as they cool.
   * Returns the root to position/rotate and the `glow` sprite to recolour.
   */
  private makeGlowPiece(size: number, coreColor: number, glowColor: number): { root: Container; glow: Sprite } {
    const root = new Container();

    const glow = new Sprite(this.glowTexture);
    glow.anchor.set(0.5);
    glow.width = size * 2.2;
    glow.height = size * 2.2;
    glow.tint = glowColor;
    glow.alpha = 0.7;
    glow.blendMode = "add";

    const core = new Sprite(this.glowTexture);
    core.anchor.set(0.5);
    core.width = size;
    core.height = size;
    core.tint = coreColor;

    root.addChild(glow, core);
    return { root, glow };
  }

  /**
   * Fires the moment a scatter key settles into place during the initial fill — a golden glow
   * burst flares up behind it and the tile itself gives a quick scale pulse, on top of the
   * sound cue that was previously the only feedback a landed key got.
   */
  private playKeyLandEffect(sprite: Sprite): void {
    sound.playKeyLand();

    const { root, glow } = this.makeGlowPiece(this.cellSize * 0.7, 0xfff4cc, 0xf2c14e);
    glow.alpha = 0.85;
    root.position.set(sprite.x, sprite.y);
    root.alpha = 0;
    this.fxBehindLayer.addChild(root);

    const baseScale = { x: sprite.scale.x, y: sprite.scale.y };
    void tween(this.app, 420, (t) => {
      const pulse = Math.sin(Math.min(1, t * 1.6) * Math.PI);
      sprite.scale.set(baseScale.x * (1 + 0.22 * pulse), baseScale.y * (1 + 0.22 * pulse));
      root.alpha = (1 - t) * 0.9;
      root.scale.set(1 + t * 1.8);
    }, () => this.skipRequested).then(() => {
      sprite.scale.set(baseScale.x, baseScale.y);
      this.removeAndDestroy(this.fxBehindLayer, root);
    });
  }

  /**
   * Bigger, held celebration pass over every scatter key currently on the board — played once,
   * right after a spin settles with enough keys to trigger Free Spins, as the beat that bridges
   * the gap before the intro screen takes over (see Game.runBaseSpin). Distinct from
   * playKeyLandEffect's quick per-key pop: every key pops up together, holds at roughly 1.6× its
   * resting size with a brighter halo, then eases back down to normal just before this resolves.
   */
  async celebrateKeys(grid: Grid, duration: number): Promise<void> {
    const cells: { col: number; row: number }[] = [];
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        if (grid[col][row] === SCATTER_ID) cells.push({ col, row });
      }
    }
    if (cells.length === 0) return;

    const sprites = cells.map(({ col, row }) => this.cellSprites[col][row]);
    const baseScales = sprites.map((s) => ({ x: s.scale.x, y: s.scale.y }));
    // Lifted into fxLayer (above every other tile, outside the board mask) for the scale-up —
    // left in spriteLayer, a key overshooting to ~1.6x would get clipped at the board edge or
    // drawn under a neighboring cell still sitting at its normal z-order. Same coordinate space
    // as spriteLayer (both sit directly under shakeLayer with no offset), so position carries over.
    for (const sprite of sprites) this.fxLayer.addChild(sprite);
    const glows = cells.map(({ col, row }) => {
      const { x, y } = this.cellCenter(col, row);
      const { root, glow } = this.makeGlowPiece(this.cellSize * 1.1, 0xfff4cc, 0xf2c14e);
      glow.alpha = 0.9;
      root.position.set(x, y);
      root.alpha = 0;
      this.fxBehindLayer.addChild(root);
      return root;
    });

    const growFrac = 0.28;
    const shrinkFrac = 0.22;
    await tween(this.app, duration, (t) => {
      let boostT: number;
      if (t < growFrac) {
        boostT = easeOutElastic(t / growFrac);
      } else if (t < 1 - shrinkFrac) {
        boostT = 1;
      } else {
        boostT = 1 - easeOutCubic((t - (1 - shrinkFrac)) / shrinkFrac);
      }
      const boost = 1 + 0.6 * Math.max(0, boostT);
      sprites.forEach((sprite, i) => sprite.scale.set(baseScales[i].x * boost, baseScales[i].y * boost));

      const glowAlpha = Math.min(1, t / growFrac) * (t < 1 - shrinkFrac ? 1 : Math.max(0, 1 - (t - (1 - shrinkFrac)) / shrinkFrac));
      glows.forEach((root) => (root.alpha = glowAlpha));
    }, () => this.skipRequested);

    sprites.forEach((sprite, i) => sprite.scale.set(baseScales[i].x, baseScales[i].y));
    for (const sprite of sprites) this.spriteLayer.addChild(sprite);
    for (const root of glows) this.removeAndDestroy(this.fxBehindLayer, root);
  }

  /**
   * Steps 2–5 — "impact": the symbol pops, then crumbles away (instead of
   * cutting to invisible) while white-cored, colour-glowing debris and
   * sparks burst outward in every direction from across the tile — ore
   * cooling from white-hot through orange to ember-red, gems glowing in
   * their own colour. An invisible shockwave pulse nudges neighboring
   * symbols outward and back, and the whole board shakes — harder for
   * bigger clusters. All of this runs concurrently inside one tween.
   */
  private async shatterCells(
    step: Pick<CascadeStep, "clusters" | "removedCells" | "heatLevel">,
    timing: AnimTiming,
  ): Promise<void> {
    const duration = timing.explodeDuration;
    const symbolByKey = new Map<string, SymbolId>();
    for (const cluster of step.clusters) {
      for (const cell of cluster.cells) symbolByKey.set(`${cell.col},${cell.row}`, cluster.symbol);
    }

    const sprites = step.removedCells.map(({ col, row }) => this.cellSprites[col][row]);
    // Each crumbling sprite gets its own fixed twist direction/magnitude, picked once up front.
    const spriteTwists = sprites.map(() => (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3));

    interface Piece {
      root: Container;
      glow: Sprite;
      startX: number;
      startY: number;
      vx: number;
      vy: number;
      spin: number;
      isOre: boolean;
    }
    const shards: Piece[] = [];
    const sparks: Piece[] = [];

    for (const cell of step.removedCells) {
      const { col, row } = cell;
      const symbolId = symbolByKey.get(`${col},${row}`)!;
      const isOre = ORE_SYMBOL_IDS.has(symbolId);
      const color = SYMBOL_BY_ID[symbolId].color;
      const { x, y } = this.cellCenter(col, row);

      const pieceCount = isOre ? 10 + Math.floor(Math.random() * 6) : 4 + Math.floor(Math.random() * 3);
      for (let i = 0; i < pieceCount; i++) {
        // Spawn spread across the tile and launch outward along that same
        // angle, so debris radiates evenly from the centre instead of all
        // starting on top of each other and flying only up/down.
        const angle = Math.random() * Math.PI * 2;
        const spawnDist = Math.random() * this.cellSize * 0.4;
        const spawnX = x + Math.cos(angle) * spawnDist;
        const spawnY = y + Math.sin(angle) * spawnDist;
        const speed = this.cellSize * (isOre ? 0.5 + Math.random() * 0.6 : 0.6 + Math.random() * 0.7);
        const size = this.cellSize * 0.05;
        const coreColor = isOre ? 0xfff6e8 : nearWhite(color);
        const glowColor = isOre ? HOT_METAL_RAMP[0] : color;

        const { root, glow } = this.makeGlowPiece(size, coreColor, glowColor);
        root.position.set(spawnX, spawnY);
        this.fxLayer.addChild(root);
        shards.push({
          root,
          glow,
          startX: spawnX,
          startY: spawnY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          spin: (Math.random() * 2 - 1) * (isOre ? 3 : 7),
          isOre,
        });
      }

      const sparkCount = 4 + Math.floor(Math.random() * 3);
      for (let i = 0; i < sparkCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        const spawnDist = Math.random() * this.cellSize * 0.35;
        const spawnX = x + Math.cos(angle) * spawnDist;
        const spawnY = y + Math.sin(angle) * spawnDist;
        const speed = this.cellSize * (0.7 + Math.random() * 0.7);
        const r = this.cellSize * 0.025;
        const glowColor = isOre ? HOT_METAL_RAMP[0] : color;

        const { root, glow } = this.makeGlowPiece(r * 2, 0xffffff, glowColor);
        root.position.set(spawnX, spawnY);
        this.fxLayer.addChild(root);
        sparks.push({
          root,
          glow,
          startX: spawnX,
          startY: spawnY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          spin: 0,
          isOre,
        });
      }
    }

    const removedSet = new Set(step.removedCells.map((c) => `${c.col},${c.row}`));
    const pushes: { sprite: Sprite; baseX: number; baseY: number; dx: number; dy: number }[] = [];

    for (const cluster of step.clusters) {
      const cx = cluster.cells.reduce((s, c) => s + c.col, 0) / cluster.cells.length;
      const cy = cluster.cells.reduce((s, c) => s + c.row, 0) / cluster.cells.length;
      const center = this.cellCenter(Math.round(cx), Math.round(cy));

      const neighborKeys = new Set<string>();
      for (const cell of cluster.cells) {
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nc = cell.col + dc;
          const nr = cell.row + dr;
          const key = `${nc},${nr}`;
          if (nc < 0 || nc >= GRID_COLS || nr < 0 || nr >= GRID_ROWS) continue;
          if (removedSet.has(key) || neighborKeys.has(key)) continue;
          neighborKeys.add(key);
          const sprite = this.cellSprites[nc][nr];
          const dx = sprite.x - center.x;
          const dy = sprite.y - center.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const amount = this.cellSize * 0.1;
          pushes.push({ sprite, baseX: sprite.x, baseY: sprite.y, dx: (dx / dist) * amount, dy: (dy / dist) * amount });
        }
      }
    }

    // Win popups fire at the moment of impact (not up front during the
    // wind-up), so the text flies out right as the symbols actually break.
    const popupSpawns = step.clusters.map((cluster) => {
      const anchor = clusterAnchorCell(cluster.cells);
      const center = this.cellCenter(anchor.col, anchor.row);
      return { x: center.x, y: center.y, amount: cluster.payout * step.heatLevel, spawned: false };
    });

    // When several clusters pop at once, force their popups onto distinct
    // heights (min-gap spacing, keeping their natural top-to-bottom order)
    // so simultaneous wins never land on top of each other at the same row.
    if (popupSpawns.length > 1) {
      const minGap = this.cellSize * 0.6;
      const order = popupSpawns.map((_, i) => i).sort((a, b) => popupSpawns[a].y - popupSpawns[b].y);
      let prevY = -Infinity;
      for (const idx of order) {
        const popup = popupSpawns[idx];
        popup.y = Math.max(popup.y, prevY + minGap);
        prevY = popup.y;
      }
    }

    // Bigger clusters rattle the board harder — capped so mega-clusters don't go overboard.
    const shakeAmp = this.cellSize * 0.015 * Math.min(2.5, 1 + step.removedCells.length / 12);
    const popFrac = 0.18;
    // Window right after the pop where the sprite shrinks+fades+twists away, instead of cutting straight to invisible.
    const crumbleFrac = 0.34;
    const shardGravity = this.cellSize * 2.5;
    const sparkGravity = this.cellSize * 1.2;
    const shockwaveFrac = 0.6;

    let impactSoundPlayed = false;
    await tween(this.app, duration, (t) => {
      sprites.forEach((sprite, i) => {
        const base = this.cellSize * SYMBOL_FIT;
        if (t < popFrac) {
          const local = t / popFrac;
          sprite.alpha = 1;
          const growth = 1 + 0.15 * local;
          sprite.width = base * growth;
          sprite.height = base * growth;
          sprite.rotation = 0;
        } else if (t < crumbleFrac) {
          const local = (t - popFrac) / (crumbleFrac - popFrac);
          const eased = local * local;
          const scale = base * 1.15 * (1 - eased);
          sprite.width = scale;
          sprite.height = scale;
          sprite.alpha = 1 - eased;
          sprite.rotation = spriteTwists[i] * eased;
        } else {
          sprite.alpha = 0;
        }
      });

      if (t >= popFrac) {
        if (!impactSoundPlayed) {
          impactSoundPlayed = true;
          sound.playCascadeImpact(step.heatLevel);
        }
        for (const popup of popupSpawns) {
          if (popup.spawned) continue;
          popup.spawned = true;
          this.spawnPayoutPopup(popup.x, popup.y, popup.amount, timing.payoutPopupDuration);
        }
      }

      const impactMs = Math.max(0, (t - popFrac) * duration);

      const shardT = Math.min(1, impactMs / (duration * (1 - popFrac)));
      const shardFade = shardT < 0.6 ? 1 : 1 - (shardT - 0.6) / 0.4;
      const shardRealT = shardT * (duration * (1 - popFrac)) / 1000;
      shards.forEach(({ root, glow, startX, startY, vx, vy, spin, isOre }) => {
        root.alpha = t < popFrac ? 0 : shardFade;
        root.x = startX + vx * shardRealT;
        root.y = startY + vy * shardRealT + 0.5 * shardGravity * shardRealT * shardRealT;
        root.rotation = spin * shardRealT;
        if (isOre) glow.tint = sampleRamp(HOT_METAL_RAMP, shardT);
      });

      const sparkT = Math.min(1, impactMs / timing.sparkDuration);
      const sparkFade = 1 - sparkT;
      const sparkRealT = (sparkT * timing.sparkDuration) / 1000;
      sparks.forEach(({ root, glow, startX, startY, vx, vy, isOre }) => {
        root.alpha = t < popFrac ? 0 : sparkFade;
        root.x = startX + vx * sparkRealT;
        root.y = startY + vy * sparkRealT + 0.5 * sparkGravity * sparkRealT * sparkRealT;
        if (isOre) glow.tint = sampleRamp(HOT_METAL_RAMP, sparkT);
      });

      // Same window a shockwave ring would have used — still drives the neighbor push, just without the visible ring.
      const shockwaveT = Math.min(1, impactMs / (duration * shockwaveFrac));
      const pulse = Math.sin(shockwaveT * Math.PI);
      pushes.forEach(({ sprite, baseX, baseY, dx, dy }) => {
        sprite.x = baseX + dx * pulse;
        sprite.y = baseY + dy * pulse;
      });

      const shakeT = Math.min(1, impactMs / timing.shakeDuration);
      const shakeDecay = 1 - shakeT;
      this.shakeLayer.x = shakeAmp * shakeDecay * Math.sin(shakeT * 37);
      this.shakeLayer.y = shakeAmp * shakeDecay * Math.cos(shakeT * 53);
    }, () => this.skipRequested);

    this.shakeLayer.position.set(0, 0);
    for (const { sprite, baseX, baseY } of pushes) sprite.position.set(baseX, baseY);
    sprites.forEach((sprite) => (sprite.rotation = 0));
    for (const { root } of shards) this.removeAndDestroy(this.fxLayer, root);
    for (const { root } of sparks) this.removeAndDestroy(this.fxLayer, root);
  }

  private async collapseAndRefill(step: CascadeStep, timing: AnimTiming): Promise<void> {
    const removedByCol = new Map<number, Set<number>>();
    for (const { col, row } of step.removedCells) {
      let set = removedByCol.get(col);
      if (!set) {
        set = new Set();
        removedByCol.set(col, set);
      }
      set.add(row);
    }

    const fallSprites: Sprite[] = [];
    const fallFrom: number[] = [];
    const fallTo: number[] = [];
    const fallCol: number[] = [];
    // Parallel to fallSprites — gridAfter already reflects both survivors (unchanged, just
    // re-indexed) and freed/refilled cells at their final row, so this doubles as the one place
    // that knows which falling tile is a scatter key, for the landing pop below.
    const fallSymbol: SymbolId[] = [];
    // Only `freed` (newly refilled) tiles get the landing pop — survivors are old keys just
    // shifting down under gravity, already popped when they first landed.
    const fallIsNew: boolean[] = [];

    for (let col = 0; col < GRID_COLS; col++) {
      const removedRows = removedByCol.get(col);
      const oldColumn = this.cellSprites[col];
      const newColumnValues = step.gridAfter[col];
      const newColumn: Sprite[] = new Array(GRID_ROWS);

      if (!removedRows || removedRows.size === 0) {
        this.cellSprites[col] = oldColumn;
        continue;
      }

      const survivors: Sprite[] = [];
      const freed: Sprite[] = [];
      for (let row = 0; row < GRID_ROWS; row++) {
        if (removedRows.has(row)) freed.push(oldColumn[row]);
        else survivors.push(oldColumn[row]);
      }
      const numNew = freed.length;

      survivors.forEach((sprite, i) => {
        const newRow = numNew + i;
        newColumn[newRow] = sprite;
        fallSprites.push(sprite);
        fallFrom.push(sprite.y);
        fallTo.push(rowCenterY(this.cellSize, newRow));
        fallCol.push(col);
        fallSymbol.push(newColumnValues[newRow]);
        fallIsNew.push(false);
      });

      freed.forEach((sprite, i) => {
        const newRow = i;
        sprite.texture = this.textures[newColumnValues[newRow]];
        sprite.alpha = 1;
        this.resetSpriteSize(sprite);
        sprite.y = -this.cellSize * (numNew - i);
        newColumn[newRow] = sprite;
        fallSprites.push(sprite);
        fallFrom.push(sprite.y);
        fallTo.push(rowCenterY(this.cellSize, newRow));
        fallCol.push(col);
        fallSymbol.push(newColumnValues[newRow]);
        fallIsNew.push(true);
      });

      this.cellSprites[col] = newColumn;
    }

    if (fallSprites.length === 0) return;

    // Gravity fall: acceleration is calibrated so a one-cell drop takes
    // timing.dropDuration, then doubled so tiles ramp up to speed twice as
    // fast. Tiles falling farther still take proportionally longer to land
    // (quadratic ease-in, matching constant acceleration) than tiles
    // falling a short distance.
    const accel = (2 * (2 * this.cellSize)) / (timing.dropDuration * timing.dropDuration);
    const bounceDuration = timing.bounceDuration;
    const restY = fallTo;
    const overshootY = restY.map((y) => y + this.cellSize * BOUNCE_OVERSHOOT_FRACTION);

    const fallDuration = fallFrom.map((from, i) => {
      const distance = Math.max(0, fallTo[i] - from);
      return Math.sqrt((2 * distance) / accel);
    });

    // A tile that doesn't move (e.g. sitting below the gap) has its own
    // fallDuration of 0, but it shouldn't spring immediately — it should
    // hold still and bounce together with the rest of its column once the
    // actually-falling tiles above it land. So the whole column's bounce is
    // timed off the column's slowest (longest-falling) tile.
    const columnLandStart = new Map<number, number>();
    for (let i = 0; i < fallSprites.length; i++) {
      const col = fallCol[i];
      columnLandStart.set(col, Math.max(columnLandStart.get(col) ?? 0, fallDuration[i]));
    }
    const landStart = fallCol.map((col) => columnLandStart.get(col)!);
    const landAt = landStart.map((s) => s + bounceDuration);
    const totalDuration = Math.max(...landAt);
    const columnLanded = new Array<boolean>(GRID_COLS).fill(false);
    const poppedKey = new Array<boolean>(fallSprites.length).fill(false);

    await tween(this.app, totalDuration, (t) => {
      const elapsedMs = t * totalDuration;
      for (let i = 0; i < fallSprites.length; i++) {
        const col = fallCol[i];
        if (!columnLanded[col] && elapsedMs >= landStart[i]) {
          columnLanded[col] = true;
          sound.playReelStop();
        }
        const fd = fallDuration[i];
        if (elapsedMs <= fd) {
          const local = fd > 0 ? elapsedMs / fd : 1;
          fallSprites[i].y = fallFrom[i] + (fallTo[i] - fallFrom[i]) * local * local;
        } else if (elapsedMs <= landStart[i]) {
          fallSprites[i].y = restY[i];
        } else if (elapsedMs <= landAt[i]) {
          const bt = (elapsedMs - landStart[i]) / bounceDuration;
          const diving = bt < BOUNCE_DOWN_FRACTION;
          const local = diving ? bt / BOUNCE_DOWN_FRACTION : (bt - BOUNCE_DOWN_FRACTION) / (1 - BOUNCE_DOWN_FRACTION);
          const eased = easeOutCubic(local);
          fallSprites[i].y = diving
            ? restY[i] + (overshootY[i] - restY[i]) * eased
            : overshootY[i] + (restY[i] - overshootY[i]) * eased;
        } else {
          fallSprites[i].y = restY[i];
        }
        if (!poppedKey[i] && fallIsNew[i] && fallSymbol[i] === SCATTER_ID && elapsedMs >= landStart[i]) {
          poppedKey[i] = true;
          this.playKeyLandEffect(fallSprites[i]);
        }
      }
    }, () => this.skipRequested);
  }

  private spawnPayoutPopup(x: number, y: number, amountMultiplier: number, duration: number): void {
    sound.playPayoutPop();
    const text = new Text({
      text: `+${amountMultiplier.toFixed(2)}×`,
      style: { fontFamily: "Arial, sans-serif", fontSize: this.cellSize * 0.48, fontWeight: "bold", fill: 0xffe3a3 },
    });
    text.anchor.set(0.5);
    text.position.set(x, y);
    text.scale.set(0);
    text.alpha = 0;
    this.fxLayer.addChild(text);

    // Pop in elastically over the first third, hold, then fade in/out smoothly at the edges.
    const startY = y;
    const scaleInFrac = 0.35;
    const fadeInFrac = 0.15;
    const fadeOutFrac = 0.25;
    tween(this.app, duration, (t) => {
      text.scale.set(easeOutElastic(Math.min(1, t / scaleInFrac)));

      if (t < fadeInFrac) text.alpha = t / fadeInFrac;
      else if (t < 1 - fadeOutFrac) text.alpha = 1;
      else text.alpha = (1 - t) / fadeOutFrac;

      text.y = startY - 30 * t;
    }, () => this.skipRequested).then(() => {
      this.fxLayer.removeChild(text);
      text.destroy();
    });
  }
}

function rowCenterY(cellSize: number, row: number): number {
  return row * cellSize + cellSize / 2;
}
