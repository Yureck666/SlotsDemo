import { Application, Container, DOMAdapter, Graphics, ImageSource, Sprite, Text, Texture } from "pixi.js";
import type { BigWinTier } from "@/config/bigWin";
import { sound } from "@/audio/SoundManager";
import { tween } from "@/render/Tween";

const TIER_LABEL: Record<BigWinTier, string> = { big: "BIG WIN!", mega: "MEGA WIN!", epic: "EPIC WIN!" };
const TIER_DURATION_MS: Record<BigWinTier, number> = { big: 3000, mega: 4000, epic: 5000 };
const TIER_COLOR: Record<BigWinTier, number> = { big: 0xffb33e, mega: 0xff7a3e, epic: 0xffe066 };
const TIER_SCALE: Record<BigWinTier, number> = { big: 1, mega: 1.25, epic: 1.6 };

interface Particle {
  gfx: Graphics;
  vy: number;
  spin: number;
}

/**
 * Full-board celebration overlay for Big/Mega/Epic wins. Flash → count-up of the spin's total win, with
 * gem-rain particles for Mega+ and a bigger/longer treatment for Epic. Click anywhere to skip straight to
 * the final amount — mirrors BoardView's `requestSkip` convention.
 */
export class BigWinOverlay extends Container {
  private readonly app: Application;
  private readonly backdrop = new Graphics();
  private readonly particleLayer = new Container();
  /** Warm radial vignette, pulsing over the epic tier only — see getVignetteTexture. */
  private readonly colorGrade: Sprite;
  private vignetteTexture: Texture | null = null;
  private readonly flash = new Graphics();
  private readonly titleText: Text;
  private readonly amountText: Text;
  private readonly particles: Particle[] = [];
  private boardWidth = 0;
  private boardHeight = 0;
  private skipRequested = false;

  constructor(app: Application) {
    super();
    this.app = app;
    this.visible = false;
    this.eventMode = "none";
    this.cursor = "pointer";

    this.colorGrade = new Sprite(Texture.EMPTY);
    this.colorGrade.anchor.set(0.5);
    this.colorGrade.tint = 0xff4e1f;
    this.colorGrade.alpha = 0;

    this.titleText = new Text({
      text: "",
      style: {
        fontFamily: "Arial, sans-serif",
        fontSize: 56,
        fontWeight: "900",
        fill: 0xffe3a3,
        stroke: { color: 0x3a1708, width: 8 },
      },
    });
    this.titleText.anchor.set(0.5);

    this.amountText = new Text({
      text: "0.00",
      style: { fontFamily: "Arial, sans-serif", fontSize: 44, fontWeight: "bold", fill: 0xffffff },
    });
    this.amountText.anchor.set(0.5);

    this.addChild(this.backdrop, this.particleLayer, this.colorGrade, this.flash, this.titleText, this.amountText);
    this.on("pointertap", () => {
      this.skipRequested = true;
    });
  }

  /** Sizes the overlay to cover the full viewport — called from Game.resize(). */
  layout(width: number, height: number): void {
    this.boardWidth = width;
    this.boardHeight = height;

    this.backdrop.clear();
    this.backdrop.rect(0, 0, width, height).fill({ color: 0x000000, alpha: 0.72 });

    this.flash.clear();
    this.flash.rect(0, 0, width, height).fill({ color: 0xffffff, alpha: 1 });

    this.colorGrade.texture = this.getVignetteTexture();
    this.colorGrade.width = width;
    this.colorGrade.height = height;
    this.colorGrade.position.set(width / 2, height / 2);

    this.titleText.position.set(width / 2, height * 0.36);
    this.amountText.position.set(width / 2, height * 0.52);
  }

  /**
   * Bakes (once, lazily) a square vignette texture — transparent at the centre, opaque white
   * reaching into the corners — stretched to the viewport and tinted warm in layout()/constructor.
   * Built from a raw canvas gradient rather than Pixi's `FillGradient` radial mode for the same
   * reason as BoardView's getGemFrameTexture: that mode pre-fills its backing texture with the
   * *last* colour stop before drawing the gradient on top, which flattens a gradient ending in an
   * opaque stop (exactly what this vignette needs) into a solid fill instead of an actual gradient.
   */
  private getVignetteTexture(): Texture {
    if (this.vignetteTexture) return this.vignetteTexture;
    const size = 256;
    const r = size / 2;
    const canvas = DOMAdapter.get().createCanvas(size, size);
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createRadialGradient(r, r, r * 0.3, r, r, r);
    gradient.addColorStop(0, "rgba(255,255,255,0)");
    gradient.addColorStop(1, "rgba(255,255,255,1)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    this.vignetteTexture = new Texture({ source: new ImageSource({ resource: canvas }) });
    return this.vignetteTexture;
  }

  async play(tier: BigWinTier, totalWinAmount: number): Promise<void> {
    this.skipRequested = false;
    this.visible = true;
    this.eventMode = "static";
    this.flash.alpha = 1;
    this.colorGrade.alpha = 0;
    const isEpic = tier === "epic";

    const scale = TIER_SCALE[tier];
    this.titleText.text = TIER_LABEL[tier];
    this.titleText.style.fill = TIER_COLOR[tier];
    this.titleText.scale.set(scale);
    this.amountText.text = "0.00";
    this.amountText.scale.set(scale);

    this.spawnParticles(tier);

    await tween(this.app, 300, (t) => {
      this.flash.alpha = 1 - t;
    }, () => this.skipRequested);

    const duration = TIER_DURATION_MS[tier];
    let lastTickT = 0;
    await tween(this.app, duration, (t) => {
      this.amountText.text = (totalWinAmount * t).toFixed(2);
      this.updateParticles();
      // Epic tier gets a pulsing warm colour-grade over the whole screen — rides on top of the
      // count-up and particle rain instead of a separate pass, so it's already fading in sync
      // with everything else once the amount settles.
      if (isEpic) {
        const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 6);
        this.colorGrade.alpha = 0.22 + 0.2 * pulse;
      }
      if (t - lastTickT > 0.045) {
        lastTickT = t;
        sound.playBigWinTick(t);
      }
    }, () => this.skipRequested);
    this.amountText.text = totalWinAmount.toFixed(2);

    await tween(this.app, tier === "epic" ? 900 : 500, (t) => {
      this.updateParticles();
      if (isEpic) this.colorGrade.alpha = 0.3 * (1 - t);
    }, () => this.skipRequested);

    this.colorGrade.alpha = 0;
    this.clearParticles();
    this.visible = false;
    this.eventMode = "none";
  }

  private spawnParticles(tier: BigWinTier): void {
    this.clearParticles();
    if (tier === "big") return;

    const count = tier === "mega" ? 18 : 32;
    for (let i = 0; i < count; i++) {
      const size = 6 + Math.random() * 8;
      const gfx = new Graphics();
      gfx.poly([0, -size, size, 0, 0, size, -size, 0]).fill({ color: TIER_COLOR[tier], alpha: 0.9 });
      gfx.x = Math.random() * this.boardWidth;
      gfx.y = -20 - Math.random() * this.boardHeight * 0.5;
      this.particleLayer.addChild(gfx);
      this.particles.push({ gfx, vy: 60 + Math.random() * 120, spin: (Math.random() * 2 - 1) * 2 });
    }
  }

  private updateParticles(): void {
    const dt = this.app.ticker.deltaMS / 1000;
    for (const p of this.particles) {
      p.gfx.y += p.vy * dt;
      p.gfx.rotation += p.spin * dt;
      if (p.gfx.y > this.boardHeight + 20) p.gfx.y = -20;
    }
  }

  private clearParticles(): void {
    for (const p of this.particles) {
      this.particleLayer.removeChild(p.gfx);
      p.gfx.destroy();
    }
    this.particles.length = 0;
  }

}
