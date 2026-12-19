import { Container, Graphics, type Text, Ticker, type Texture } from "pixi.js";
import { Button } from "./Button";
import { createGoldText } from "./goldText";
import { AUTOPLAY_CAPTION_FONT_SIZE, AUTOPLAY_CAPTION_LINE1, AUTOPLAY_CAPTION_LINE2, SPIN_BTN, TURBO_BTN } from "@/layout/designLayout";

export interface SpinPanelCallbacks {
  /** Starts a spin. Ignored while a round is already resolving — Spin is locked (Button.setBusy) until it finishes. */
  onSpin(): void;
  onTurboToggle(): void;
  /** Spin held past HOLD_DURATION_MS without releasing — starts the Autoplay loop. */
  onAutoplayStart(): void;
  /** A quick tap on Spin while Autoplay is already running — stops it. */
  onAutoplayStop(): void;
}

/** Grace period before the hold-progress ring starts appearing at all — an ordinary tap-and-release never shows it. */
const RING_START_DELAY_MS = 250;
/** How long the ring then takes to fill, once it starts — so a full Autoplay-triggering hold is RING_START_DELAY_MS + this. */
const HOLD_DURATION_MS = 550;
/** Radius of the hold-progress/active ring — flush against the circular Spin art's own edge (half its shorter side, since the art is near-circular but not perfectly square). */
const RING_RADIUS = Math.min(SPIN_BTN.w, SPIN_BTN.h) / 2;
const RING_WIDTH = 5;

export interface SpinPanelArt {
  spin?: Texture | null;
  turbo?: Texture | null;
  turboActive?: Texture | null;
}

/**
 * Right-of-board control stack: Turbo above Spin, both sharing one center x — positioned at
 * their exact Figma coordinates relative to this container's own (0,0) == TURBO_BTN's top-left.
 *
 * Spin doubles as the Autoplay trigger — the Figma reference's "HOLD TO / AUTO" caption sits just
 * below the Spin art at its exact coordinates (AUTOPLAY_CAPTION_LINE1/2; Turbo/Spin themselves sit
 * 118px higher than a first pass to leave that room). A quick tap spins once as always; holding
 * past RING_START_DELAY_MS + HOLD_DURATION_MS starts Autoplay instead — the first RING_START_DELAY_MS
 * stays silent (so an ordinary tap never flashes the ring), then a gold ring sweeps in flush against
 * the button's own edge, tracking its press/busy squeeze (Button.currentScale) so it stays glued to
 * the art instead of sitting rigid while the button animates underneath it. Caption swaps to
 * "TAP TO / STOP" once Autoplay is running, and a tap anywhere on Spin then stops it again.
 */
export class SpinPanel extends Container {
  private readonly spinButton: Button;
  private readonly turboButton: Button;
  private readonly ring = new Graphics();
  private readonly captionLine1: Text;
  private readonly captionLine2: Text;
  private holdTickHandler: (() => void) | null = null;
  private holdElapsed = 0;
  private pulseTickHandler: (() => void) | null = null;
  private pulseElapsed = 0;
  private autoplayActive = false;
  private ringCenter = { x: 0, y: 0 };

  constructor(callbacks: SpinPanelCallbacks, art: SpinPanelArt = {}) {
    super();

    this.turboButton = new Button({
      width: TURBO_BTN.w,
      height: TURBO_BTN.h,
      label: "TURBO",
      fontSize: 13,
      fillColor: 0x4a4a5a,
      texture: art.turbo,
      activeTexture: art.turboActive,
    });
    this.spinButton = new Button({ width: SPIN_BTN.w, height: SPIN_BTN.h, label: "SPIN", fontSize: 20, fillColor: 0xb84a1e, texture: art.spin });

    this.turboButton.on("pointertap", () => callbacks.onTurboToggle());
    this.spinButton.on("pointerdown", () => this.handleSpinPress(callbacks));
    this.spinButton.on("pointerup", () => this.handleSpinRelease(callbacks, true));
    this.spinButton.on("pointerupoutside", () => this.handleSpinRelease(callbacks, false));
    this.spinButton.on("pointercancel", () => this.handleSpinRelease(callbacks, false));

    this.turboButton.position.set(0, 0);
    const centerX = TURBO_BTN.x + TURBO_BTN.w / 2;
    this.spinButton.position.set(centerX - SPIN_BTN.w / 2 - TURBO_BTN.x, SPIN_BTN.y - TURBO_BTN.y);
    this.ringCenter = {
      x: this.spinButton.x + SPIN_BTN.w / 2,
      y: this.spinButton.y + SPIN_BTN.h / 2,
    };
    this.ring.position.set(this.ringCenter.x, this.ringCenter.y);
    this.ring.eventMode = "none";

    // Same embossed gold-gradient style as every other panel title (BALANCE/BET/LAST WIN) — two
    // separate Text objects, one per line, matching the Figma reference's own two text nodes
    // ("HOLD TO" / "AUTO") rather than a single multi-line label.
    this.captionLine1 = createGoldText("", AUTOPLAY_CAPTION_FONT_SIZE);
    this.captionLine2 = createGoldText("", AUTOPLAY_CAPTION_FONT_SIZE);
    this.captionLine1.position.set(
      AUTOPLAY_CAPTION_LINE1.x + AUTOPLAY_CAPTION_LINE1.w / 2 - TURBO_BTN.x,
      AUTOPLAY_CAPTION_LINE1.y + AUTOPLAY_CAPTION_LINE1.h / 2 - TURBO_BTN.y,
    );
    this.captionLine2.position.set(
      AUTOPLAY_CAPTION_LINE2.x + AUTOPLAY_CAPTION_LINE2.w / 2 - TURBO_BTN.x,
      AUTOPLAY_CAPTION_LINE2.y + AUTOPLAY_CAPTION_LINE2.h / 2 - TURBO_BTN.y,
    );
    this.setCaptionText();

    this.addChild(this.turboButton, this.captionLine1, this.captionLine2, this.ring, this.spinButton);
  }

  /** Locks Spin into the pressed/darkened look for the whole duration of a round (including any Free Spins bonus) — see Button.setBusy. */
  setSpinning(spinning: boolean): void {
    this.spinButton.setBusy(spinning);
  }

  setTurboActive(active: boolean): void {
    this.turboButton.setActive(active);
  }

  setSpinEnabled(enabled: boolean): void {
    this.spinButton.setDisabled(!enabled);
  }

  /** Reflects GameState.autoplay — swaps the caption text and starts/stops the persistent pulsing ring. */
  setAutoplayActive(active: boolean): void {
    if (this.autoplayActive === active) return;
    this.autoplayActive = active;
    this.setCaptionText();
    if (active) {
      this.pulseElapsed = 0;
      this.stopPulse();
      const handler = (): void => {
        this.pulseElapsed += Ticker.shared.deltaMS;
        this.drawActiveRing();
      };
      this.pulseTickHandler = handler;
      Ticker.shared.add(handler);
    } else {
      this.stopPulse();
      this.ring.clear();
    }
  }

  private setCaptionText(): void {
    this.captionLine1.text = this.autoplayActive ? "TAP TO" : "HOLD TO";
    this.captionLine2.text = this.autoplayActive ? "STOP" : "AUTO";
  }

  private handleSpinPress(callbacks: SpinPanelCallbacks): void {
    if (this.autoplayActive) return;
    this.holdElapsed = 0;
    this.stopHold();
    const handler = (): void => {
      this.holdElapsed += Ticker.shared.deltaMS;
      const t = Math.min(1, Math.max(0, this.holdElapsed - RING_START_DELAY_MS) / HOLD_DURATION_MS);
      this.drawHoldRing(t);
      if (this.holdElapsed >= RING_START_DELAY_MS + HOLD_DURATION_MS) {
        this.stopHold();
        callbacks.onAutoplayStart();
      }
    };
    this.holdTickHandler = handler;
    Ticker.shared.add(handler);
  }

  private handleSpinRelease(callbacks: SpinPanelCallbacks, releasedOverButton: boolean): void {
    const wasHolding = this.holdTickHandler !== null;
    this.stopHold();

    if (this.autoplayActive) {
      if (releasedOverButton) callbacks.onAutoplayStop();
      return;
    }
    if (releasedOverButton && wasHolding) callbacks.onSpin();
  }

  private stopHold(): void {
    if (this.holdTickHandler) {
      Ticker.shared.remove(this.holdTickHandler);
      this.holdTickHandler = null;
    }
    this.holdElapsed = 0;
    if (!this.autoplayActive) this.ring.clear();
  }

  private stopPulse(): void {
    if (this.pulseTickHandler) {
      Ticker.shared.remove(this.pulseTickHandler);
      this.pulseTickHandler = null;
    }
  }

  /** Gold arc sweeping clockwise from the top as the hold-to-autoplay press builds up, 0 (nothing) to 1 (just about to trigger). */
  private drawHoldRing(t: number): void {
    this.ring.scale.set(this.spinButton.currentScale);
    this.ring.clear();
    if (t <= 0) return;
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * t;
    this.ring.arc(0, 0, RING_RADIUS, start, end).stroke({ width: RING_WIDTH, color: 0xffd27a, alpha: 0.95, cap: "round" });
  }

  /** Full ring, breathing in alpha — shown continuously while Autoplay is running. */
  private drawActiveRing(): void {
    this.ring.scale.set(this.spinButton.currentScale);
    const breathe = 0.55 + 0.35 * Math.sin(this.pulseElapsed / 260);
    this.ring.clear();
    this.ring.circle(0, 0, RING_RADIUS).stroke({ width: RING_WIDTH, color: 0xffd27a, alpha: breathe, cap: "round" });
  }
}
