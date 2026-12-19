import { Container, Graphics, Text } from "pixi.js";
import { createGoldText, DISPLAY_FONT } from "./goldText";
import { tween } from "@/render/Tween";
import type { Application } from "pixi.js";

const BAR_W = 360;
const BAR_H = 10;

/**
 * First thing on screen while assets load — branded wordmark over a progress bar, screen-anchored
 * (not part of designRoot, same reasoning as TestMenu/BigWinOverlay: it must size itself against the
 * real viewport before Game has even built the letterboxed design layer). Game.init() reports real
 * load progress via setProgress rather than a fake/timed fill, since every asset load is already
 * tracked individually (see UiTextureFactory/SymbolTextureFactory's onAssetLoaded hooks).
 */
export class Preloader extends Container {
  private readonly app: Application;
  private readonly backdrop = new Graphics();
  private readonly logo: Text;
  private readonly sub: Text;
  private readonly barTrack = new Graphics();
  private readonly barFill = new Graphics();
  private progress = 0;

  constructor(app: Application) {
    super();
    this.app = app;

    this.backdrop.eventMode = "none";

    this.logo = createGoldText("EMBER VAULT", 64);
    this.sub = new Text({
      text: "Loading…",
      style: { fontFamily: DISPLAY_FONT, fontSize: 20, fill: 0xcbb79a },
    });
    this.sub.anchor.set(0.5);

    this.addChild(this.backdrop, this.logo, this.sub, this.barTrack, this.barFill);
    this.drawBar();
  }

  layout(width: number, height: number): void {
    this.backdrop.clear();
    this.backdrop.rect(0, 0, width, height).fill(0x0b0708);

    const cx = width / 2;
    const cy = height / 2;
    this.logo.position.set(cx, cy - 36);
    this.sub.position.set(cx, cy + 56);
    this.barTrack.position.set(cx - BAR_W / 2, cy + 20);
    this.barFill.position.set(cx - BAR_W / 2, cy + 20);
    this.drawBar();
  }

  /** fraction 0..1 — real share of assets resolved so far. */
  setProgress(fraction: number): void {
    this.progress = Math.max(0, Math.min(1, fraction));
    this.drawBar();
  }

  private drawBar(): void {
    this.barTrack.clear();
    this.barTrack.roundRect(0, 0, BAR_W, BAR_H, BAR_H / 2).fill({ color: 0xffffff, alpha: 0.08 });
    this.barTrack.roundRect(0, 0, BAR_W, BAR_H, BAR_H / 2).stroke({ width: 1, color: 0xd1844a, alpha: 0.4 });

    this.barFill.clear();
    const w = Math.max(BAR_H, BAR_W * this.progress);
    this.barFill.roundRect(0, 0, w, BAR_H, BAR_H / 2).fill({ color: 0xffd27a, alpha: 0.95 });
  }

  /** Fades the whole screen out once the game underneath is ready to show. */
  async hide(): Promise<void> {
    await tween(this.app, 420, (t) => {
      this.alpha = 1 - t;
    });
    this.visible = false;
    this.destroy({ children: true });
  }
}
