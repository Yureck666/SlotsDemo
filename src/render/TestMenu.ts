import { Container } from "pixi.js";
import { Button } from "./Button";

const TOGGLE_SIZE = 48;
const PANEL_GAP = 8;
const TEST_W = 170;
const TEST_H = 44;

export interface TestMenuCallbacks {
  /** Dev/QA: forces a spin guaranteed to land a winning cluster. */
  onForceWinTest(): void;
  /** Dev/QA: forces a spin guaranteed to land 4 scatter keys, triggering Free Spins. */
  onForceBonusTest(): void;
  /** Dev/QA: forces a spin that wins on every cascade until Heat hits its max. */
  onForceMaxHeatTest(): void;
}

/** Small collapsed "⋯" toggle, tucked in a screen corner — expands to reveal the dev/QA TEST WIN / TEST BONUS / TEST MAX HEAT buttons. */
export class TestMenu extends Container {
  private readonly toggleButton: Button;
  private readonly panel = new Container();
  private readonly testWinButton: Button;
  private readonly testBonusButton: Button;
  private readonly testMaxHeatButton: Button;
  private expanded = false;

  constructor(callbacks: TestMenuCallbacks) {
    super();

    this.toggleButton = new Button({ width: TOGGLE_SIZE, height: TOGGLE_SIZE, label: "⋯", fontSize: 22, fillColor: 0x33333e });
    this.toggleButton.on("pointertap", () => this.setExpanded(!this.expanded));

    this.testWinButton = new Button({ width: TEST_W, height: TEST_H, label: "TEST WIN", fontSize: 13, fillColor: 0x2e7d4f });
    this.testBonusButton = new Button({ width: TEST_W, height: TEST_H, label: "TEST BONUS", fontSize: 12, fillColor: 0x6a4fae });
    this.testMaxHeatButton = new Button({ width: TEST_W, height: TEST_H, label: "TEST MAX HEAT", fontSize: 11, fillColor: 0xae4f2e });
    this.testWinButton.position.set(0, TOGGLE_SIZE + PANEL_GAP);
    this.testBonusButton.position.set(0, TOGGLE_SIZE + PANEL_GAP + TEST_H + PANEL_GAP);
    this.testMaxHeatButton.position.set(0, TOGGLE_SIZE + PANEL_GAP + (TEST_H + PANEL_GAP) * 2);

    this.testWinButton.on("pointertap", () => callbacks.onForceWinTest());
    this.testBonusButton.on("pointertap", () => callbacks.onForceBonusTest());
    this.testMaxHeatButton.on("pointertap", () => callbacks.onForceMaxHeatTest());

    this.panel.addChild(this.testWinButton, this.testBonusButton, this.testMaxHeatButton);
    this.panel.visible = false;

    this.addChild(this.toggleButton, this.panel);
  }

  private setExpanded(expanded: boolean): void {
    this.expanded = expanded;
    this.panel.visible = expanded;
  }

  setTestEnabled(enabled: boolean): void {
    this.testWinButton.setDisabled(!enabled);
    this.testBonusButton.setDisabled(!enabled);
    this.testMaxHeatButton.setDisabled(!enabled);
  }
}
