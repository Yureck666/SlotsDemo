import { Container, type Texture } from "pixi.js";
import { Button } from "./Button";
import { INFO_BTN, SOUND_BTN } from "@/layout/designLayout";

export interface IconBarCallbacks {
  onInfo(): void;
  onSoundToggle(): void;
}

export interface IconBarArt {
  info?: Texture | null;
  sound?: Texture | null;
  soundMuted?: Texture | null;
}

/**
 * Paytable (INFO) + mute toggle (SOUND), stacked — positioned at their exact Figma coordinates
 * (both buttons share one center x), relative to this container's own (0,0). Caller positions
 * this container at INFO_BTN's top-left once; it never repositions itself afterwards.
 */
export class IconBar extends Container {
  private readonly infoButton: Button;
  private readonly soundButton: Button;

  constructor(callbacks: IconBarCallbacks, art: IconBarArt = {}) {
    super();

    this.infoButton = new Button({ width: INFO_BTN.w, height: INFO_BTN.h, label: "INFO", fontSize: 14, fillColor: 0x4a4a5a, texture: art.info });
    this.soundButton = new Button({
      width: SOUND_BTN.w,
      height: SOUND_BTN.h,
      label: "SOUND",
      fontSize: 13,
      fillColor: 0x4a4a5a,
      texture: art.sound,
      activeTexture: art.soundMuted,
    });

    this.infoButton.on("pointertap", () => callbacks.onInfo());
    this.soundButton.on("pointertap", () => callbacks.onSoundToggle());

    // Both positioned relative to IconBar's own origin == INFO_BTN's top-left (see Game.ts).
    this.infoButton.position.set(0, 0);
    const centerX = INFO_BTN.x + INFO_BTN.w / 2;
    this.soundButton.position.set(centerX - SOUND_BTN.w / 2 - INFO_BTN.x, SOUND_BTN.y - INFO_BTN.y);

    this.addChild(this.infoButton, this.soundButton);
  }

  setMuted(muted: boolean): void {
    this.soundButton.setLabel(muted ? "MUTED" : "SOUND");
    this.soundButton.setActive(muted);
  }

  setEnabled(enabled: boolean): void {
    this.infoButton.setDisabled(!enabled);
  }
}
