import { Container, Sprite, type Text, type Texture } from "pixi.js";
import { createGoldText } from "./goldText";
import { FREE_SPINS_BANNER, FREE_SPINS_COUNTER_CENTER, FREE_SPINS_COUNTER_FONT_SIZE } from "@/layout/designLayout";

export interface FreeSpinsBadgeArt {
  banner?: Texture | null;
}

/** "FREE SPINS" banner with the remaining-spins count drawn over its blank right half — hidden outside Free Spins mode. Sized and positioned at its native Figma dimensions. */
export class FreeSpinsBadge extends Container {
  private readonly countText: Text;

  constructor(art: FreeSpinsBadgeArt = {}) {
    super();

    if (art.banner) {
      const sprite = new Sprite(art.banner);
      sprite.width = FREE_SPINS_BANNER.w;
      sprite.height = FREE_SPINS_BANNER.h;
      this.addChild(sprite);
    }

    this.countText = createGoldText("0", FREE_SPINS_COUNTER_FONT_SIZE);
    this.countText.position.set(FREE_SPINS_COUNTER_CENTER.x, FREE_SPINS_COUNTER_CENTER.y);
    this.addChild(this.countText);

    this.visible = false;
  }

  show(count: number): void {
    this.countText.text = String(count);
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}
