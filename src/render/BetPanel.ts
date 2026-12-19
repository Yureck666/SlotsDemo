import { Container, Sprite, type Text, type Texture } from "pixi.js";
import { Button } from "./Button";
import { createGoldText, createValueText } from "./goldText";
import {
  BET_MINUS_CENTER,
  BET_PLUS_CENTER,
  BET_STEPPER_BTN,
  BET_VALUE_FONT_SIZE,
  PANEL_TITLE_FONT_SIZE,
  PETAL_H,
  PETAL_PILL_CENTER,
  PETAL_PILL_NARROW,
  PETAL_TITLE_CENTER,
  PETAL_W,
} from "@/layout/designLayout";

export interface BetPanelCallbacks {
  onBetDecrease(): void;
  onBetIncrease(): void;
}

export interface BetPanelArt {
  betMinus?: Texture | null;
  betPlus?: Texture | null;
  /** Shared "petal" backdrop — same art as Balance/Last Win panels. */
  panelBg?: Texture | null;
  /** Narrow value-readout pill, sized to sit between the −/+ buttons. */
  valuePill?: Texture | null;
}

/**
 * Bet "petal" panel: BET title centered above a value pill flanked by −/+ steppers — same
 * footprint and petal background as Balance/Last Win (see PetalPanel), just with its own layout
 * since it carries the stepper buttons. Every piece sits at its exact Figma-derived position.
 */
export class BetPanel extends Container {
  private readonly betMinus: Button;
  private readonly betPlus: Button;
  private readonly betText: Text;

  constructor(callbacks: BetPanelCallbacks, art: BetPanelArt = {}) {
    super();

    if (art.panelBg) {
      const bg = new Sprite(art.panelBg);
      bg.width = PETAL_W;
      bg.height = PETAL_H;
      this.addChild(bg);
    }

    const titleText = createGoldText("BET", PANEL_TITLE_FONT_SIZE);
    titleText.position.set(PETAL_TITLE_CENTER.x, PETAL_TITLE_CENTER.y);
    this.addChild(titleText);

    if (art.valuePill) {
      const pill = new Sprite(art.valuePill);
      pill.anchor.set(0.5);
      pill.width = PETAL_PILL_NARROW.w;
      pill.height = PETAL_PILL_NARROW.h;
      pill.position.set(PETAL_PILL_CENTER.x, PETAL_PILL_CENTER.y);
      this.addChild(pill);
    }

    this.betText = createValueText("1.00", BET_VALUE_FONT_SIZE);
    this.betText.position.set(PETAL_PILL_CENTER.x, PETAL_PILL_CENTER.y);
    this.addChild(this.betText);

    this.betMinus = new Button({ width: BET_STEPPER_BTN, height: BET_STEPPER_BTN, label: "−", texture: art.betMinus });
    this.betPlus = new Button({ width: BET_STEPPER_BTN, height: BET_STEPPER_BTN, label: "+", texture: art.betPlus });
    this.betMinus.position.set(BET_MINUS_CENTER.x - BET_STEPPER_BTN / 2, BET_MINUS_CENTER.y - BET_STEPPER_BTN / 2);
    this.betPlus.position.set(BET_PLUS_CENTER.x - BET_STEPPER_BTN / 2, BET_PLUS_CENTER.y - BET_STEPPER_BTN / 2);

    this.betMinus.on("pointertap", () => callbacks.onBetDecrease());
    this.betPlus.on("pointertap", () => callbacks.onBetIncrease());

    this.addChild(this.betMinus, this.betPlus);
  }

  setBet(value: number): void {
    this.betText.text = value.toFixed(2);
  }

  setBetControlsEnabled(enabled: boolean): void {
    this.betMinus.setDisabled(!enabled);
    this.betPlus.setDisabled(!enabled);
  }
}
