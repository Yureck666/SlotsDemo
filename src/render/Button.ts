import { Container, FillGradient, Graphics, Sprite, Text, Ticker, type Texture } from "pixi.js";
import { sound } from "@/audio/SoundManager";
import { goldLabelStyle } from "./goldText";

export interface ButtonOptions {
  width: number;
  height: number;
  label: string;
  fontSize?: number;
  fillColor?: number;
  /** Custom art for the resting/disabled state. Falls back to the procedural pill when omitted or not yet loaded. */
  texture?: Texture | null;
  /** Custom art swapped in while active (e.g. Turbo on, Sound muted). Falls back to the procedural tint when omitted. */
  activeTexture?: Texture | null;
  /** Hides the text label — defaults to true once `texture` is set, since the art is expected to carry its own icon/label. */
  hideLabel?: boolean;
  /** Renders the procedural fallback as a circle instead of a rounded-rect pill (e.g. a close "✕" button). Ignored once `texture` is set. */
  round?: boolean;
  /** Renders the label in the same embossed gold display font as panel titles (BET/BALANCE/Paytable), instead of the plain bold Arial label. */
  goldLabel?: boolean;
}

const easeOutQuad = (t: number): number => 1 - (1 - t) * (1 - t);

/** Springy scale-in: overshoots past 1 a couple of times before settling — Penner's easeOutElastic. */
const easeOutElastic = (t: number): number => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c4 = (2 * Math.PI) / 3;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
};

function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** How far a button shrinks on press, as a fraction of its resting scale. */
const PRESS_SCALE = 0.88;
const PRESS_DURATION = 90;
/** Bouncier/slower than the press-down, so the release reads as a springy pop back to rest. */
const RELEASE_DURATION = 320;
/** How far the press darken pulls the tint toward black (0 = no change, 1 = black). */
const PRESS_DARKEN = 0.3;
const DARKEN_FADE_DURATION = 160;
/** Darker than the quick press feedback — used while a button is held "busy" (e.g. Spin mid-roll). */
const BUSY_DARKEN = 0.45;

/** Small reusable button: custom-art sprite when provided, else a procedural pill — centered label, pointer-tap wiring, disabled/active state, elastic press feedback. */
export class Button extends Container {
  // Everything visual lives in here rather than directly under `this`, pivoted and positioned
  // on its own center — so the press animation can scale it around the button's middle without
  // shifting its on-screen position (scaling `this` directly would shrink toward its top-left
  // corner, since that's where callers position it from).
  private readonly visual = new Container();
  private readonly bg = new Graphics();
  private readonly art: Sprite | null;
  private readonly labelText: Text;
  private readonly fillColor: number;
  private readonly w: number;
  private readonly h: number;
  private readonly texture: Texture | null;
  private readonly activeTexture: Texture | null;
  private readonly round: boolean;
  private scaleAnimHandler: (() => void) | null = null;
  private darkenAnimHandler: (() => void) | null = null;
  /** Tint the art/bg sits at before any press/busy darken is layered on top — see setActive and applyTint. */
  private activeTint = 0xffffff;
  /** Current press/busy darken amount, 0..1 — layered on top of activeTint by applyTint, never written to `.tint` directly. */
  private darkenAmount = 0;
  /** Locked into the pressed/darkened look by game state (e.g. Spin while a round is resolving) rather than by the pointer — holds until `setBusy(false)`, not released on pointerup. */
  private busy = false;
  disabled = false;

  constructor(opts: ButtonOptions) {
    super();
    this.w = opts.width;
    this.h = opts.height;
    this.fillColor = opts.fillColor ?? 0x7a3b1e;
    this.texture = opts.texture ?? null;
    this.activeTexture = opts.activeTexture ?? null;
    this.round = opts.round ?? false;

    this.visual.pivot.set(this.w / 2, this.h / 2);
    this.visual.position.set(this.w / 2, this.h / 2);
    this.addChild(this.visual);

    this.visual.addChild(this.bg);

    if (this.texture) {
      this.art = new Sprite(this.texture);
      this.art.anchor.set(0.5);
      this.art.position.set(this.w / 2, this.h / 2);
      this.fitArt(this.art);
      this.visual.addChild(this.art);
    } else {
      this.art = null;
    }

    this.labelText = new Text({
      text: opts.label,
      style: opts.goldLabel
        ? goldLabelStyle(opts.fontSize ?? 16)
        : { fontFamily: "Arial, sans-serif", fontSize: opts.fontSize ?? 16, fontWeight: "bold", fill: 0xfff0dc },
    });
    this.labelText.anchor.set(0.5);
    this.labelText.position.set(this.w / 2, this.h / 2);
    this.labelText.visible = !(opts.hideLabel ?? Boolean(this.texture));
    this.visual.addChild(this.labelText);

    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointerdown", () => this.handlePress());
    this.on("pointerup", () => this.handleRelease());
    this.on("pointerupoutside", () => this.handleRelease());
    this.on("pointercancel", () => this.handleRelease());

    this.redraw();
  }

  setLabel(text: string): void {
    this.labelText.text = text;
  }

  /** Current press/busy squeeze scale (1 = resting) — lets an external overlay (e.g. SpinPanel's Autoplay ring) track the same squeeze instead of sitting rigid while the button animates under it. */
  get currentScale(): number {
    return this.visual.scale.x;
  }

  setDisabled(disabled: boolean): void {
    this.disabled = disabled;
    this.updateEventMode();
    if (disabled && !this.busy) {
      // Pointer events stop reaching a disabled button, so a press already in flight would
      // otherwise get stuck mid-squeeze/darkened — snap it back to rest instead. Skipped while
      // `busy`, which owns the squeeze/darken look on its own terms (see setBusy).
      this.stopAnim("scale");
      this.stopAnim("darken");
      this.visual.scale.set(1);
      this.darkenAmount = 0;
      this.applyTint();
    }
    this.redraw();
  }

  /**
   * Locks the button into the pressed/darkened look, held until `setBusy(false)` — for state
   * that blocks the button for a while (e.g. Spin during a round) rather than a quick tap.
   * Also blocks pointer input for the duration, on top of whatever `setDisabled` has set.
   */
  setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    this.updateEventMode();
    if (busy) {
      this.animateScale(PRESS_SCALE, PRESS_DURATION, easeOutQuad);
      this.animateDarken(BUSY_DARKEN, PRESS_DURATION);
    } else {
      this.animateScale(1, RELEASE_DURATION, easeOutElastic);
      this.animateDarken(0, DARKEN_FADE_DURATION);
      this.redraw();
    }
  }

  setActive(active: boolean): void {
    if (this.art && this.activeTexture) {
      this.art.texture = active ? this.activeTexture : this.texture!;
      this.fitArt(this.art);
    } else {
      this.activeTint = active ? 0xffd27a : 0xffffff;
      this.applyTint();
    }
  }

  private updateEventMode(): void {
    this.eventMode = this.disabled || this.busy ? "none" : "static";
  }

  private handlePress(): void {
    if (this.disabled || this.busy) return;
    sound.playUiClick();
    this.animateScale(PRESS_SCALE, PRESS_DURATION, easeOutQuad);
    this.animateDarken(PRESS_DARKEN, PRESS_DURATION);
  }

  private handleRelease(): void {
    if (this.disabled || this.busy) return;
    this.animateScale(1, RELEASE_DURATION, easeOutElastic);
    this.animateDarken(0, DARKEN_FADE_DURATION);
  }

  private stopAnim(kind: "scale" | "darken"): void {
    const handler = kind === "scale" ? this.scaleAnimHandler : this.darkenAnimHandler;
    if (!handler) return;
    Ticker.shared.remove(handler);
    if (kind === "scale") this.scaleAnimHandler = null;
    else this.darkenAnimHandler = null;
  }

  private animateScale(target: number, duration: number, ease: (t: number) => number): void {
    this.stopAnim("scale");
    const from = this.visual.scale.x;
    let elapsed = 0;
    const handler = (): void => {
      elapsed += Ticker.shared.deltaMS;
      const t = Math.min(1, elapsed / duration);
      this.visual.scale.set(from + (target - from) * ease(t));
      if (t >= 1) this.stopAnim("scale");
    };
    this.scaleAnimHandler = handler;
    Ticker.shared.add(handler);
  }

  private animateDarken(target: number, duration: number): void {
    this.stopAnim("darken");
    const from = this.darkenAmount;
    let elapsed = 0;
    const handler = (): void => {
      elapsed += Ticker.shared.deltaMS;
      const t = Math.min(1, elapsed / duration);
      this.darkenAmount = from + (target - from) * t;
      this.applyTint();
      if (t >= 1) this.stopAnim("darken");
    };
    this.darkenAnimHandler = handler;
    Ticker.shared.add(handler);
  }

  /**
   * Tints only the actual art/bg shape toward black by `darkenAmount`, on top of `activeTint`.
   * Deliberately a tint (not a black overlay rect sized to the whole w×h box) — a round or
   * otherwise non-rectangular sprite would otherwise show a darkened square behind/around it
   * wherever the box is bigger than the art (see fitArt's contain-fit), and a plain overlay
   * also ignores the sprite's own alpha, darkening its fully-transparent padding too.
   */
  private applyTint(): void {
    const tint = lerpColor(this.activeTint, 0x000000, this.darkenAmount);
    if (this.art) this.art.tint = tint;
    else this.bg.tint = tint;
  }

  /** Scales art to fit inside the button's w×h box without distortion (contain, not stretch) — keeps round/odd-shaped art circular instead of stretching it into an oval. */
  private fitArt(sprite: Sprite): void {
    const tex = sprite.texture;
    const scale = Math.min(this.w / tex.width, this.h / tex.height);
    sprite.width = tex.width * scale;
    sprite.height = tex.height * scale;
  }

  private redraw(): void {
    // Busy owns the squeeze/darken look via animateScale/animateDarken — skip the flat disabled
    // dim here so the two don't fight (and so there's nothing to undo once busy clears).
    if (this.busy) return;
    if (this.art) {
      this.art.alpha = this.disabled ? 0.4 : 1;
    } else {
      const radius = this.round ? Math.min(this.w, this.h) / 2 : this.h * 0.25;
      const alpha = this.disabled ? 0.4 : 1;
      const gradient = new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        textureSpace: "local",
        colorStops: [
          { offset: 0, color: lerpColor(this.fillColor, 0xffffff, 0.28) },
          { offset: 0.5, color: this.fillColor },
          { offset: 1, color: lerpColor(this.fillColor, 0x000000, 0.38) },
        ],
      });
      this.bg.clear();
      this.bg.roundRect(0, 0, this.w, this.h, radius).fill({ fill: gradient, alpha });
      // Glassy top highlight — a lighter band across the upper half, giving the pill some volume.
      this.bg
        .roundRect(1.5, 1.5, this.w - 3, this.h * 0.46, Math.max(0, radius - 1.5))
        .fill({ color: 0xffffff, alpha: this.disabled ? 0 : 0.14 });
      this.bg.roundRect(0, 0, this.w, this.h, radius).stroke({ width: 2, color: 0xffd9a0, alpha: this.disabled ? 0.15 : 0.55 });
      this.bg.roundRect(0, 0, this.w, this.h, radius).stroke({ width: 1, color: 0x000000, alpha: 0.45 });
    }
    this.labelText.alpha = this.disabled ? 0.5 : 1;
  }

  override destroy(options?: Parameters<Container["destroy"]>[0]): void {
    this.stopAnim("scale");
    this.stopAnim("darken");
    super.destroy(options);
  }
}
