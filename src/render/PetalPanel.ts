import { Container, Sprite, type Text, type Texture } from "pixi.js";
import { createGoldText, createValueText } from "./goldText";
import { PANEL_TITLE_FONT_SIZE, PETAL_H, PETAL_PILL_CENTER, PETAL_TITLE_CENTER, PETAL_W, VALUE_TEXT_FONT_SIZE } from "@/layout/designLayout";

export interface PetalPanelArt {
  bg?: Texture | null;
  pill?: Texture | null;
}

/**
 * One "petal"-shaped bottom panel: gold title above a dark value pill, both centered on the
 * panel's own width — used for Balance and Last Win (Bet has its own file, since it also carries
 * the −/+ steppers). Every piece sits at its exact Figma-derived position; nothing here is
 * recomputed on resize — only the shared root container that holds this panel scales as a whole.
 *
 * Layer order matches the Figma reference exactly, and that order isn't the same for every panel:
 * Balance/Bet stack their title text last (on top of the panel background and pill). Last Win's
 * group has its title FIRST instead — behind both the panel background and the pill/value number,
 * so it reads as sitting under the panel's own texture rather than printed on top of it. Pass
 * `titleBehindPanel` for that variant.
 */
export class PetalPanel extends Container {
  private readonly valueText: Text;

  constructor(title: string, pillSize: { w: number; h: number }, art: PetalPanelArt = {}, titleBehindPanel = false) {
    super();

    const titleText = createGoldText(title, PANEL_TITLE_FONT_SIZE);
    titleText.position.set(PETAL_TITLE_CENTER.x, PETAL_TITLE_CENTER.y);

    const bg = art.bg ? new Sprite(art.bg) : null;
    if (bg) {
      bg.width = PETAL_W;
      bg.height = PETAL_H;
    }

    const pill = art.pill ? new Sprite(art.pill) : null;
    if (pill) {
      pill.anchor.set(0.5);
      pill.width = pillSize.w;
      pill.height = pillSize.h;
      pill.position.set(PETAL_PILL_CENTER.x, PETAL_PILL_CENTER.y);
    }

    if (titleBehindPanel) this.addChild(titleText);
    if (bg) this.addChild(bg);
    if (!titleBehindPanel) this.addChild(titleText);
    if (pill) this.addChild(pill);

    this.valueText = createValueText("0.00", VALUE_TEXT_FONT_SIZE);
    this.valueText.position.set(PETAL_PILL_CENTER.x, PETAL_PILL_CENTER.y);
    this.addChild(this.valueText);
  }

  setValue(text: string): void {
    this.valueText.text = text;
  }
}
