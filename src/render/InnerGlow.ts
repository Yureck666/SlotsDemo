import { Container, Sprite, Texture, type Application } from "pixi.js";
import type { Rect } from "@/layout/designLayout";

/** Ramp-up time (ms) of the glow's own brightness — short, so it snaps to visible almost immediately. */
const ATTACK_MS = 120;
/** Ramp-down time (ms) — much longer than the attack, so the glow lingers and eases out instead of matching its own quick rise. */
const DECAY_MS = 900;

/**
 * Continuous pulsing inner glow over a fixed design-space rect (see designLayout.GLOW_AREA) —
 * sits above the console frame/board/heat gauge, below the petal panels and side buttons (which
 * don't overlap GLOW_AREA at all, per the Figma reference). Combines two independent on/off
 * sources — anticipation's local suspense cue and the Free Spins ambient pulse — so one ending
 * doesn't cut the other off: if anticipation fires mid-bonus, the glow stays lit through it and
 * keeps going once anticipation itself clears, for as long as Free Spins is still active.
 *
 * The shape itself is never drawn here — `texture` is the Figma "GlowArea" sprite (white RGB
 * with the glow baked entirely into its alpha channel, recoloured from the original black export
 * so Pixi's `.tint` actually has something to multiply — black × any tint is still black), sized
 * 1:1 to GLOW_AREA with no stretching. This class only ever tints and fades that sprite's alpha.
 */
export class InnerGlow {
  private readonly app: Application;
  private readonly rect: Rect;
  private readonly texture: Texture | null;
  private sprite: Sprite | null = null;
  private ticking = false;
  private t = 0;
  private envelope = 0;
  private targetEnvelope = 0;
  private speed = 1.8;
  private anticipationActive = false;
  private freeSpinsActive = false;
  private heatBoostActive = false;
  private heatBoostTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(app: Application, rect: Rect, texture: Texture | null) {
    this.app = app;
    this.rect = rect;
    this.texture = texture;
  }

  /** Adds the (initially invisible) glow sprite to `parent`, positioned/sized to this glow's rect. Call once, after construction. No-ops if the GlowArea asset is missing — see UiTextureFactory. */
  attachTo(parent: Container): void {
    if (!this.texture) return;
    const sprite = new Sprite(this.texture);
    sprite.anchor.set(0.5);
    sprite.width = this.rect.w;
    sprite.height = this.rect.h;
    sprite.position.set(this.rect.x + this.rect.w / 2, this.rect.y + this.rect.h / 2);
    sprite.tint = 0xffd27a;
    sprite.blendMode = "add";
    sprite.alpha = 0;
    sprite.eventMode = "none";
    parent.addChild(sprite);
    this.sprite = sprite;
  }

  /** Anticipation's own contribution — faster, more urgent pulse, takes priority over the ambient speed whenever it's running. */
  setAnticipationActive(active: boolean): void {
    this.anticipationActive = active;
    this.apply();
  }

  /** The Free Spins ambient contribution — slower, standing pulse for the whole bonus. */
  setFreeSpinsActive(active: boolean): void {
    this.freeSpinsActive = active;
    this.apply();
  }

  /**
   * Whenever Heat ticks up a level — the exact same soft ambient glow as Free Spins/anticipation,
   * just a brief burst instead of a held state, so Heat gets a visible beat without a separate,
   * differently-shaped effect of its own.
   */
  triggerHeatBoost(isMax: boolean): void {
    if (this.heatBoostTimer) clearTimeout(this.heatBoostTimer);
    this.heatBoostActive = true;
    this.apply();
    this.heatBoostTimer = setTimeout(() => {
      this.heatBoostActive = false;
      this.heatBoostTimer = null;
      this.apply();
    }, isMax ? 600 : 350);
  }

  private apply(): void {
    const active = this.anticipationActive || this.freeSpinsActive || this.heatBoostActive;
    this.speed = this.anticipationActive ? 4.5 : 1.8;
    this.targetEnvelope = active ? 1 : 0;
    if (active) this.ensureTicking();
  }

  private ensureTicking(): void {
    if (this.ticking) return;
    this.ticking = true;
    this.app.ticker.add(this.tick);
  }

  private readonly tick = (): void => {
    const dt = this.app.ticker.deltaMS;
    this.t += dt / 1000;

    if (this.envelope < this.targetEnvelope) {
      this.envelope = Math.min(this.targetEnvelope, this.envelope + dt / ATTACK_MS);
    } else if (this.envelope > this.targetEnvelope) {
      this.envelope = Math.max(this.targetEnvelope, this.envelope - dt / DECAY_MS);
    }

    if (this.sprite) {
      const pulse = 0.5 + 0.5 * Math.sin(this.t * this.speed);
      this.sprite.alpha = this.envelope * (0.22 + 0.33 * pulse);
    }

    if (this.envelope <= 0 && this.targetEnvelope === 0) {
      this.app.ticker.remove(this.tick);
      this.ticking = false;
    }
  };
}
