import { Container, Graphics, Sprite, type Application, type Text, type Texture } from "pixi.js";
import { HEAT_CAP_BASE } from "@/config/board";
import { PANEL_TITLE_FONT_SIZE } from "@/layout/designLayout";
import { createGoldText } from "@/render/goldText";
import { tween } from "@/render/Tween";

/** Thickness of the vertical bar (its width) — same whether discrete segments or the continuous fill bar is showing. */
const GAUGE_THICK = 166;
const SEGMENT_GAP = 5;
/** Above this ceiling, individual segments would be too thin to read — switch to one continuous fill bar. */
const DISCRETE_MODE_MAX = 10;
/**
 * Local center y (relative to the gauge's own origin at HEAT_WINDOW.y) matching where board_frame.png
 * used to bake its static "HEAT" title just below the gauge column — measured directly from the
 * art's pixels (design-space bbox y 834–882.5, minus the gauge's HEAT_WINDOW.y origin of 156) before
 * that title was painted out in favor of this live label.
 */
const LABEL_CENTER_Y = 702;

/** Cold-to-white-hot color ramp used to colour the gauge when no art is loaded, sampled continuously by t∈[0,1]. */
const HEAT_RAMP: readonly [number, number, number][] = [
  [0x5c, 0x1a, 0x10], // dim ember
  [0xd1, 0x4a, 0x1f], // forge orange
  [0xff, 0xb3, 0x3e], // bright flame
  [0xff, 0xf4, 0xcc], // white-hot
];

/**
 * Eased fill fraction for the continuous (Free Spins) bar: steep near ×1 so early multiplier
 * levels already read as meaningful progress, then flattens out as heat climbs toward the
 * uncapped ladder's top — each level adds a bit less fill than the one before it, e.g.
 * ×1→0%, ×2→20%, ×3→~35%, ×4→~46%. Still reaches exactly 1 at `max` (the power curve
 * guarantees (1-u)^EASE_POWER = 0 when u = 1).
 */
const CONTINUOUS_EASE_POWER = 10;

function continuousFillT(level: number, max: number): number {
  const u = max <= 1 ? 1 : (level - 1) / (max - 1);
  const clamped = Math.max(0, Math.min(1, u));
  return 1 - (1 - clamped) ** CONTINUOUS_EASE_POWER;
}

function colorAtT(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const span = clamped * (HEAT_RAMP.length - 1);
  const seg = Math.min(HEAT_RAMP.length - 2, Math.floor(span));
  const localT = span - seg;
  const a = HEAT_RAMP[seg];
  const b = HEAT_RAMP[seg + 1];
  const r = Math.round(a[0] + (b[0] - a[0]) * localT);
  const g = Math.round(a[1] + (b[1] - a[1]) * localT);
  const bch = Math.round(a[2] + (b[2] - a[2]) * localT);
  return (r << 16) | (g << 8) | bch;
}

export interface HeatGaugeArt {
  /** Cold→hot colour-ramp tiles for discrete segments (index 0 coolest). Mapped onto however many segments the gauge actually has by nearest position, not 1:1. */
  segments?: readonly (Texture | null)[];
  /** Continuous gradient bar for the uncapped Free Spins ladder. */
  continuous?: Texture | null;
}

interface SegmentSlot {
  root: Container;
  gfx: Graphics;
  art: Sprite | null;
}

/**
 * Vertical forge "heat" scale, shown to the left of the board, filling bottom-to-top as heat
 * builds. Stretched via `layout()` to match whatever height it's given (the board's own height,
 * in practice — see Game.resize) rather than a fixed pixel size, so segments subdivide evenly
 * no matter the viewport. Base game (max ≤ 10): one lit segment per cascade. Free Spins
 * (max = 50): individual segments would be unreadable, so it switches to a single continuous
 * fill bar — matches the spec's "the Heat scale grows and becomes the screen's main element".
 */
export class HeatGauge extends Container {
  private readonly app: Application;
  private readonly glowTexture: Texture;
  private readonly track = new Container();
  private segments: SegmentSlot[] = [];
  private segmentLength = 0;
  private readonly barBg = new Graphics();
  private readonly continuousArt: Sprite | null;
  private readonly barFill = new Graphics();
  /** Bright additive flash laid over the whole bar — pulsed by celebrateLevelUp when Heat ticks up. */
  private readonly levelUpFlash = new Graphics();
  private readonly labelText: Text;
  private readonly art: HeatGaugeArt;
  private max = HEAT_CAP_BASE;
  private level = 1;
  private totalHeight = GAUGE_THICK;

  constructor(app: Application, glowTexture: Texture, art: HeatGaugeArt = {}, initialMax: number = HEAT_CAP_BASE) {
    super();
    this.app = app;
    this.glowTexture = glowTexture;
    this.art = art;

    this.addChild(this.track);

    this.levelUpFlash.blendMode = "add";
    this.levelUpFlash.alpha = 0;
    this.addChild(this.levelUpFlash);

    this.continuousArt = art.continuous ? new Sprite(art.continuous) : null;

    // Same embossed gold style as the BALANCE/BET panel titles — centered where board_frame.png
    // used to bake its static "HEAT" title (see LABEL_CENTER_Y), now reading the live level instead.
    this.labelText = createGoldText("HEAT ×1", PANEL_TITLE_FONT_SIZE);
    this.addChild(this.labelText);

    this.max = initialMax;
    this.rebuild();
  }

  /** Sets the bar's total height (e.g. to match the board's) — segments/fill redraw to subdivide it evenly. */
  layout(totalHeight: number): void {
    this.totalHeight = Math.max(GAUGE_THICK, totalHeight);
    this.rebuild();
  }

  /** Rebuilds the gauge for a new ceiling. */
  setMax(max: number): void {
    if (max === this.max) {
      this.redraw();
      return;
    }
    this.max = max;
    this.rebuild();
  }

  setHeat(level: number): void {
    this.level = Math.max(1, Math.min(level, this.max));
    this.redraw();
  }

  /** Picks the closest available segment art tile for position `i` of `count` — the gauge usually has more levels than the 5 provided ramp tiles. */
  private segmentTextureFor(i: number, count: number): Texture | null {
    const tiles = this.art.segments;
    if (!tiles || tiles.length === 0) return null;
    const idx = count <= 1 ? 0 : Math.round((i / (count - 1)) * (tiles.length - 1));
    return tiles[idx] ?? null;
  }

  private rebuild(): void {
    for (const slot of this.segments) slot.root.destroy({ children: true });
    this.segments = [];
    this.track.removeChildren();

    if (this.max <= DISCRETE_MODE_MAX) {
      this.segmentLength = (this.totalHeight - SEGMENT_GAP * (this.max - 1)) / this.max;
      for (let i = 0; i < this.max; i++) {
        const root = new Container();
        // Index 0 sits at the bottom of the column, so the gauge fills upward as heat rises.
        root.y = (this.max - 1 - i) * (this.segmentLength + SEGMENT_GAP);

        const gfx = new Graphics();
        root.addChild(gfx);

        const tex = this.segmentTextureFor(i, this.max);
        const art = tex ? new Sprite(tex) : null;
        if (art) {
          art.width = GAUGE_THICK;
          art.height = this.segmentLength;
          root.addChild(art);
        }

        this.track.addChild(root);
        this.segments.push({ root, gfx, art });
      }
    } else {
      this.track.addChild(this.barBg, this.barFill);
      if (this.continuousArt) this.barBg.addChild(this.continuousArt);
    }

    this.redraw();
  }

  private redraw(): void {
    const clamped = this.level;
    this.labelText.text = `HEAT ×${clamped}`;
    this.labelText.position.set(GAUGE_THICK / 2, LABEL_CENTER_Y);

    if (this.max <= DISCRETE_MODE_MAX) {
      for (let i = 0; i < this.segments.length; i++) {
        const lit = i < clamped;
        const { gfx, art } = this.segments[i];

        if (lit && art) {
          art.visible = true;
          gfx.visible = false;
          continue;
        }
        if (art) art.visible = false;

        gfx.visible = true;
        gfx.clear();
        const t = this.max <= 1 ? 1 : i / (this.max - 1);
        const color = lit ? colorAtT(t) : 0x241512;
        gfx.roundRect(0, 0, GAUGE_THICK, this.segmentLength, 6).fill({ color });
        gfx.roundRect(0, 0, GAUGE_THICK, this.segmentLength, 6).stroke({ width: 2, color: 0x000000, alpha: lit ? 0.25 : 0.4 });
        gfx.alpha = lit ? 1 : 0.6;
      }
    } else {
      const t = continuousFillT(clamped, this.max);
      const fillLen = Math.max(GAUGE_THICK, this.totalHeight * Math.max(0, Math.min(1, t)));

      this.barBg.clear();
      if (this.continuousArt) {
        // The art is the gauge's full-height colour ramp, always shown in full — darkening the
        // not-yet-reached top portion (instead of stretching a shorter crop of it) keeps the
        // gradient itself undistorted at any fill level.
        this.continuousArt.width = GAUGE_THICK;
        this.continuousArt.height = this.totalHeight;
      } else {
        this.barBg.roundRect(0, 0, GAUGE_THICK, this.totalHeight, 8).fill({ color: 0x241512 });
        this.barBg.roundRect(0, 0, GAUGE_THICK, this.totalHeight, 8).stroke({ width: 2, color: 0x000000, alpha: 0.4 });
      }

      this.barFill.clear();
      if (this.continuousArt) {
        const dimHeight = this.totalHeight - fillLen;
        if (dimHeight > 0) this.barFill.rect(0, 0, GAUGE_THICK, dimHeight).fill({ color: 0x0a0604, alpha: 0.78 });
      } else {
        // Bottom-anchored: grows upward from the base as `t` rises, rather than from the top down.
        this.barFill.roundRect(0, this.totalHeight - fillLen, GAUGE_THICK, fillLen, 8).fill({ color: colorAtT(t) });
      }
    }
  }

  /** Width of the bar itself (not counting the label, which may be wider and overflows centered under it). */
  get trackThickness(): number {
    return GAUGE_THICK;
  }

  /**
   * Called whenever Heat ticks up a level — a bright flash sweeps over the whole bar, brighter and
   * longer on the level that actually maxes out the gauge, which also spawns an ember burst shooting
   * up off the top of the track (the "crowning" beat for hitting the Heat ceiling).
   */
  celebrateLevelUp(isMax: boolean): void {
    this.levelUpFlash.clear();
    this.levelUpFlash.roundRect(0, 0, GAUGE_THICK, this.totalHeight, 8).fill({ color: isMax ? 0xffffff : 0xffd27a });

    const duration = isMax ? 560 : 280;
    void tween(this.app, duration, (t) => {
      const pulse = Math.sin(t * Math.PI);
      this.levelUpFlash.alpha = pulse * (isMax ? 0.9 : 0.5);
    });

    if (isMax) this.spawnMaxHeatBurst();
  }

  /** Ember particles bursting upward off the top of the track — the max-Heat "crown" beat. */
  private spawnMaxHeatBurst(): void {
    const originX = GAUGE_THICK / 2;
    const count = 18;
    const pieces: { sprite: Sprite; vx: number; vy: number }[] = [];

    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.5;
      const speed = 90 + Math.random() * 150;
      const size = this.totalHeight * 0.04 + Math.random() * this.totalHeight * 0.03;
      const sprite = new Sprite(this.glowTexture);
      sprite.anchor.set(0.5);
      sprite.tint = 0xfff1c2;
      sprite.blendMode = "add";
      sprite.width = size;
      sprite.height = size;
      sprite.position.set(originX, 0);
      this.addChild(sprite);
      pieces.push({ sprite, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
    }

    void tween(this.app, 700, (t) => {
      pieces.forEach(({ sprite, vx, vy }) => {
        sprite.x = originX + vx * t;
        sprite.y = vy * t + 110 * t * t;
        sprite.alpha = 1 - t;
      });
    }).then(() => {
      for (const { sprite } of pieces) {
        this.removeChild(sprite);
        sprite.destroy();
      }
    });
  }
}
