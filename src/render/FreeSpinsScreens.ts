import { Container, FillGradient, Graphics, Text } from "pixi.js";
import { Button } from "./Button";
import { createGoldText } from "./goldText";

const PANEL_W = 440;
const PANEL_H = 320;

const GOLD = 0xd1844a;
const GOLD_BRIGHT = 0xffd27a;
const MUTED = 0xcbb79a;

function drawBackdrop(g: Graphics, width: number, height: number): void {
  g.clear();
  g.rect(0, 0, width, height).fill({ color: 0x000000, alpha: 0.8 });
}

/** Riveted dark-leather frame with a gold rim — same panel art as the Paytable overlay. */
function drawPanel(g: Graphics, x: number, y: number, w: number, h: number): void {
  const bgGradient = new FillGradient({
    type: "linear",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    textureSpace: "local",
    colorStops: [
      { offset: 0, color: 0x2a1c14 },
      { offset: 0.5, color: 0x1c1310 },
      { offset: 1, color: 0x120b08 },
    ],
  });

  g.clear();
  g.roundRect(x - 5, y - 5, w + 10, h + 10, 20).fill({ color: 0x000000, alpha: 0.35 });
  g.roundRect(x, y, w, h, 16).fill({ fill: bgGradient, alpha: 0.98 });
  g.roundRect(x, y, w, h, 16).stroke({ width: 4, color: GOLD, alpha: 0.9 });
  g.roundRect(x + 6, y + 6, w - 12, h - 12, 11).stroke({ width: 2, color: 0x000000, alpha: 0.5 });
  g.roundRect(x + 9, y + 9, w - 18, h - 18, 9).stroke({ width: 1.5, color: GOLD_BRIGHT, alpha: 0.22 });

  const inset = 13;
  const corners: Array<[number, number]> = [
    [x + inset, y + inset],
    [x + w - inset, y + inset],
    [x + inset, y + h - inset],
    [x + w - inset, y + h - inset],
  ];
  for (const [cx, cy] of corners) {
    g.circle(cx, cy, 3.5).fill({ color: 0xffe3a3, alpha: 0.9 });
    g.circle(cx, cy, 3.5).stroke({ width: 1, color: 0x000000, alpha: 0.5 });
  }
}

/** Thin gold rule with a diamond ornament, centered under a title. */
function drawDivider(g: Graphics, cx: number, midY: number, lineHalf: number): void {
  g.clear();
  g.moveTo(cx - lineHalf, midY).lineTo(cx - 9, midY).stroke({ width: 2, color: GOLD, alpha: 0.7 });
  g.moveTo(cx + 9, midY).lineTo(cx + lineHalf, midY).stroke({ width: 2, color: GOLD, alpha: 0.7 });
  g.poly([cx, midY - 5, cx + 5, midY, cx, midY + 5, cx - 5, midY]).fill({ color: GOLD_BRIGHT, alpha: 0.9 });
}

/** A labeled stat card (small caps label over a bold gold value) — used in pairs for the two headline numbers on each screen. */
class StatChip extends Container {
  private readonly card = new Graphics();
  private readonly valueText: Text;
  private readonly labelText: Text;
  private w = 0;
  private h = 0;

  constructor(label: string) {
    super();
    this.labelText = new Text({
      text: label,
      style: { fontFamily: "Arial, sans-serif", fontSize: 12, fontWeight: "700", fill: MUTED },
    });
    this.labelText.anchor.set(0.5, 0);

    this.valueText = new Text({
      text: "",
      style: { fontFamily: "Arial, sans-serif", fontSize: 23, fontWeight: "900", fill: GOLD_BRIGHT },
    });
    this.valueText.anchor.set(0.5, 0);

    this.addChild(this.card, this.labelText, this.valueText);
  }

  setValue(text: string): void {
    this.valueText.text = text;
    this.valueText.position.set(this.w / 2, this.h / 2 + 2);
  }

  layout(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.card.clear();
    this.card.roundRect(0, 0, w, h, 10).fill({ color: 0xffffff, alpha: 0.05 });
    this.card.roundRect(0, 0, w, h, 10).stroke({ width: 1.5, color: GOLD, alpha: 0.4 });
    this.labelText.position.set(w / 2, h * 0.22);
    this.valueText.position.set(w / 2, h / 2 + 2);
  }
}

/** Entry screen shown once a base-game spin lands enough scatter keys — the bonus "entry splash" from the spec. */
export class FreeSpinsIntroScreen extends Container {
  private readonly backdrop = new Graphics();
  private readonly panel = new Graphics();
  private readonly divider = new Graphics();
  private readonly titleText = createGoldText("FREE SPINS", 32);
  private readonly keysChip = new StatChip("KEYS ON BOARD");
  private readonly spinsChip = new StatChip("FREE SPINS");
  private readonly startButton = new Button({ width: 160, height: 52, label: "START", fontSize: 20, fillColor: 0xb84a1e, goldLabel: true });

  constructor() {
    super();
    this.visible = false;
    this.eventMode = "none";

    this.addChild(this.backdrop, this.panel, this.titleText, this.divider, this.keysChip, this.spinsChip, this.startButton);
  }

  layout(width: number, height: number): void {
    drawBackdrop(this.backdrop, width, height);

    const w = Math.min(PANEL_W, width * 0.9);
    const h = Math.min(PANEL_H, height * 0.8);
    const x = (width - w) / 2;
    const y = (height - h) / 2;
    drawPanel(this.panel, x, y, w, h);
    drawDivider(this.divider, x + w / 2, y + 62, w * 0.22);

    this.titleText.position.set(width / 2, y + 40);

    const chipGap = 16;
    const chipPadX = 30;
    const chipW = (w - chipPadX * 2 - chipGap) / 2;
    const chipH = 78;
    const chipY = y + 100;
    this.keysChip.layout(chipW, chipH);
    this.spinsChip.layout(chipW, chipH);
    this.keysChip.position.set(x + chipPadX, chipY);
    this.spinsChip.position.set(x + chipPadX + chipW + chipGap, chipY);

    this.startButton.position.set(width / 2 - this.startButton.width / 2, y + h - this.startButton.height - 28);
  }

  /** Resolves once the player taps Start. */
  show(keyCount: number, spinsAwarded: number): Promise<void> {
    this.keysChip.setValue(String(keyCount));
    this.spinsChip.setValue(String(spinsAwarded));
    this.visible = true;
    this.eventMode = "static";

    return new Promise((resolve) => {
      const onTap = (): void => {
        this.startButton.off("pointertap", onTap);
        this.visible = false;
        this.eventMode = "none";
        resolve();
      };
      this.startButton.on("pointertap", onTap);
    });
  }
}

/** Result screen shown once the Free Spins bonus ends — "summary: total win, max Heat" from the spec. */
export class FreeSpinsOutroScreen extends Container {
  private readonly backdrop = new Graphics();
  private readonly panel = new Graphics();
  private readonly divider = new Graphics();
  private readonly titleText = createGoldText("BONUS RESULT", 30);
  private readonly winChip = new StatChip("BONUS WIN");
  private readonly heatChip = new StatChip("MAX HEAT");
  private readonly returnButton = new Button({ width: 200, height: 52, label: "CONTINUE", fontSize: 18, fillColor: 0xb84a1e, goldLabel: true });

  constructor() {
    super();
    this.visible = false;
    this.eventMode = "none";

    this.addChild(this.backdrop, this.panel, this.titleText, this.divider, this.winChip, this.heatChip, this.returnButton);
  }

  layout(width: number, height: number): void {
    drawBackdrop(this.backdrop, width, height);

    const w = Math.min(PANEL_W, width * 0.9);
    const h = Math.min(PANEL_H, height * 0.8);
    const x = (width - w) / 2;
    const y = (height - h) / 2;
    drawPanel(this.panel, x, y, w, h);
    drawDivider(this.divider, x + w / 2, y + 62, w * 0.22);

    this.titleText.position.set(width / 2, y + 40);

    const chipGap = 16;
    const chipPadX = 30;
    const chipW = (w - chipPadX * 2 - chipGap) / 2;
    const chipH = 78;
    const chipY = y + 100;
    this.winChip.layout(chipW, chipH);
    this.heatChip.layout(chipW, chipH);
    this.winChip.position.set(x + chipPadX, chipY);
    this.heatChip.position.set(x + chipPadX + chipW + chipGap, chipY);

    this.returnButton.position.set(width / 2 - this.returnButton.width / 2, y + h - this.returnButton.height - 28);
  }

  /** Resolves once the player taps Continue. */
  show(totalWin: number, maxHeat: number): Promise<void> {
    this.winChip.setValue(totalWin.toFixed(2));
    this.heatChip.setValue(`×${maxHeat}`);
    this.visible = true;
    this.eventMode = "static";

    return new Promise((resolve) => {
      const onTap = (): void => {
        this.returnButton.off("pointertap", onTap);
        this.visible = false;
        this.eventMode = "none";
        resolve();
      };
      this.returnButton.on("pointertap", onTap);
    });
  }
}
