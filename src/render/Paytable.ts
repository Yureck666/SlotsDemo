import { Container, FillGradient, Graphics, Text } from "pixi.js";
import { Button } from "./Button";
import { createGoldText } from "./goldText";
import { sound } from "@/audio/SoundManager";
import { SYMBOLS, SCATTER_ID } from "@/config/symbols";
import { HEAT_CAP_BASE, CLUSTER_MIN_SIZE } from "@/config/board";
import {
  HEAT_CAP_FREE_SPINS,
  RETRIGGER_MIN_KEYS,
  RETRIGGER_BONUS_SPINS,
  BONUS_WIN_CAP_MULTIPLIER,
  freeSpinsForKeyCount,
} from "@/config/bonus";
import {
  RTP_TOTAL,
  RTP_BASE,
  RTP_FREE_SPINS,
  VOLATILITY,
  BASE_HIT_FREQUENCY,
  FREE_SPINS_TRIGGER_RATE,
  MAX_OBSERVED_WIN_MULTIPLIER,
} from "@/config/rtp";

const PANEL_W = 660;
const PANEL_H = 560;
const PAGE_COUNT = 4;
const TIER_LABELS = ["5-6", "7-8", "9-10", "11-13", "14+"];
const PAGE_TITLES = ["SYMBOLS & PAYOUTS", "HEAT RULES", "FREE SPINS RULES", "GAME INFO"];

const GOLD = 0xd1844a;
const GOLD_BRIGHT = 0xffd27a;
const INK = 0xfff0dc;
const MUTED = 0xcbb79a;

/** 3-page info overlay: symbols & payouts / Heat rules / Free Spins rules. Content reads live config, not hardcoded numbers. */
export class Paytable extends Container {
  private readonly backdrop = new Graphics();
  private readonly panel = new Graphics();
  private readonly divider = new Graphics();
  private readonly dots = new Graphics();
  private readonly pageTitle = createGoldText("", 25);
  private readonly content = new Container();
  private readonly prevButton = new Button({ width: 52, height: 44, label: "◀", fontSize: 15 });
  private readonly nextButton = new Button({ width: 52, height: 44, label: "▶", fontSize: 15 });
  private readonly closeButton = new Button({ width: 40, height: 40, label: "×", fontSize: 22, fillColor: 0xb3372f, round: true });
  private page = 0;
  private panelBounds = { x: 0, y: 0, w: PANEL_W, h: PANEL_H };
  private onCloseRequested: (() => void) | null = null;

  constructor() {
    super();
    this.visible = false;
    this.eventMode = "none";

    this.prevButton.on("pointertap", () => this.setPage(this.page - 1));
    this.nextButton.on("pointertap", () => this.setPage(this.page + 1));
    this.closeButton.on("pointertap", () => this.close());

    this.addChild(
      this.backdrop,
      this.panel,
      this.pageTitle,
      this.divider,
      this.content,
      this.dots,
      this.prevButton,
      this.nextButton,
      this.closeButton,
    );
  }

  /** Called whenever the close (×) button is tapped — lets Game clear `state.modalOpen`. */
  setOnCloseRequested(fn: () => void): void {
    this.onCloseRequested = fn;
  }

  layout(width: number, height: number): void {
    this.backdrop.clear();
    this.backdrop.rect(0, 0, width, height).fill({ color: 0x000000, alpha: 0.8 });

    const w = Math.min(PANEL_W, width * 0.94);
    const h = Math.min(PANEL_H, height * 0.88);
    const x = (width - w) / 2;
    const y = (height - h) / 2;
    this.panelBounds = { x, y, w, h };

    this.drawPanel(x, y, w, h);
    this.drawDivider(x, y, w);

    this.pageTitle.position.set(width / 2, y + 32);
    this.content.position.set(x + 28, y + 86);

    this.prevButton.position.set(x + 18, y + h - 54);
    this.nextButton.position.set(x + w - 18 - this.nextButton.width, y + h - 54);
    this.closeButton.position.set(x + w - 16 - this.closeButton.width, y + 14);

    this.dots.position.set(width / 2, y + h - 32);
    this.renderDots();

    if (this.visible) this.renderPage();
  }

  open(): void {
    this.page = 0;
    this.visible = true;
    this.eventMode = "static";
    sound.playModalOpen();
    this.renderPage();
  }

  close(): void {
    this.visible = false;
    this.eventMode = "none";
    sound.playModalClose();
    this.onCloseRequested?.();
  }

  private setPage(page: number): void {
    this.page = Math.max(0, Math.min(PAGE_COUNT - 1, page));
    this.renderPage();
  }

  /** Riveted dark-leather frame with a bright gold rim and a faint inner line — echoes the board/HUD panel art elsewhere in the game. */
  private drawPanel(x: number, y: number, w: number, h: number): void {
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

    this.panel.clear();
    this.panel.roundRect(x - 5, y - 5, w + 10, h + 10, 22).fill({ color: 0x000000, alpha: 0.35 });
    this.panel.roundRect(x, y, w, h, 18).fill({ fill: bgGradient, alpha: 0.98 });
    this.panel.roundRect(x, y, w, h, 18).stroke({ width: 4, color: GOLD, alpha: 0.9 });
    this.panel.roundRect(x + 6, y + 6, w - 12, h - 12, 13).stroke({ width: 2, color: 0x000000, alpha: 0.5 });
    this.panel.roundRect(x + 9, y + 9, w - 18, h - 18, 11).stroke({ width: 1.5, color: GOLD_BRIGHT, alpha: 0.22 });

    const inset = 14;
    const corners: Array<[number, number]> = [
      [x + inset, y + inset],
      [x + w - inset, y + inset],
      [x + inset, y + h - inset],
      [x + w - inset, y + h - inset],
    ];
    for (const [cx, cy] of corners) {
      this.panel.circle(cx, cy, 4).fill({ color: 0xffe3a3, alpha: 0.9 });
      this.panel.circle(cx, cy, 4).stroke({ width: 1, color: 0x000000, alpha: 0.5 });
    }
  }

  /** Thin gold rule with a diamond ornament, centered under the title. */
  private drawDivider(x: number, y: number, w: number): void {
    this.divider.clear();
    const midY = y + 56;
    const cx = x + w / 2;
    const lineHalf = w * 0.26;
    this.divider.moveTo(cx - lineHalf, midY).lineTo(cx - 9, midY).stroke({ width: 2, color: GOLD, alpha: 0.7 });
    this.divider.moveTo(cx + 9, midY).lineTo(cx + lineHalf, midY).stroke({ width: 2, color: GOLD, alpha: 0.7 });
    this.divider.poly([cx, midY - 5, cx + 5, midY, cx, midY + 5, cx - 5, midY]).fill({ color: GOLD_BRIGHT, alpha: 0.9 });
  }

  private renderDots(): void {
    this.dots.clear();
    const spacing = 18;
    const startX = -((PAGE_COUNT - 1) * spacing) / 2;
    for (let i = 0; i < PAGE_COUNT; i++) {
      const active = i === this.page;
      this.dots.circle(startX + i * spacing, 0, active ? 5 : 3.5).fill({ color: active ? GOLD_BRIGHT : 0x6b5a48, alpha: active ? 1 : 0.8 });
    }
  }

  private renderPage(): void {
    this.content.removeChildren();
    const contentW = this.panelBounds.w - 56;

    this.pageTitle.text = PAGE_TITLES[this.page];

    if (this.page === 0) this.renderSymbolsPage(contentW);
    else if (this.page === 1) this.renderHeatPage(contentW);
    else if (this.page === 2) this.renderFreeSpinsPage(contentW);
    else this.renderGameInfoPage(contentW);

    this.renderDots();
    this.prevButton.setDisabled(this.page === 0);
    this.nextButton.setDisabled(this.page === PAGE_COUNT - 1);
  }

  private renderSymbolsPage(contentW: number): void {
    const nameColX = 30;
    const tierStartX = nameColX + 104;
    const tierColW = (contentW - tierStartX) / TIER_LABELS.length;
    const headerH = 28;

    const header = new Graphics();
    header.roundRect(0, 0, contentW, headerH, 8).fill({ color: 0x3a2412, alpha: 0.85 });
    header.roundRect(0, 0, contentW, headerH, 8).stroke({ width: 1, color: GOLD, alpha: 0.5 });
    this.content.addChild(header);

    const clusterLabel = new Text({
      text: "CLUSTER",
      style: { fontFamily: "Arial, sans-serif", fontSize: 11, fontWeight: "700", fill: MUTED },
    });
    clusterLabel.anchor.set(0, 0.5);
    clusterLabel.position.set(nameColX, headerH / 2);
    this.content.addChild(clusterLabel);

    TIER_LABELS.forEach((label, i) => {
      const t = new Text({
        text: label,
        style: { fontFamily: "Arial, sans-serif", fontSize: 13, fontWeight: "900", fill: GOLD_BRIGHT },
      });
      t.anchor.set(1, 0.5);
      t.position.set(tierStartX + tierColW * (i + 1) - 8, headerH / 2);
      this.content.addChild(t);
    });

    let y = headerH + 6;
    const rowH = 30;
    let rowIndex = 0;
    for (const def of SYMBOLS) {
      if (def.id === SCATTER_ID) continue;

      if (rowIndex % 2 === 0) {
        const stripe = new Graphics();
        stripe.roundRect(0, y, contentW, rowH, 6).fill({ color: 0xffffff, alpha: 0.035 });
        this.content.addChild(stripe);
      }

      const swatch = new Graphics();
      swatch.roundRect(0, y + rowH / 2 - 9, 18, 18, 5).fill(def.color);
      swatch.roundRect(0, y + rowH / 2 - 9, 18, 18, 5).stroke({ width: 1, color: 0x000000, alpha: 0.45 });
      this.content.addChild(swatch);

      const name = new Text({
        text: def.name,
        style: { fontFamily: "Arial, sans-serif", fontSize: 14, fontWeight: "600", fill: INK },
      });
      name.anchor.set(0, 0.5);
      name.position.set(nameColX, y + rowH / 2);
      this.content.addChild(name);

      def.payouts.forEach((p, i) => {
        const isTopTier = i === def.payouts.length - 1;
        const t = new Text({
          text: p.toFixed(2),
          style: {
            fontFamily: "Arial, sans-serif",
            fontSize: 13,
            fontWeight: isTopTier ? "800" : "400",
            fill: isTopTier ? GOLD_BRIGHT : MUTED,
          },
        });
        t.anchor.set(1, 0.5);
        t.position.set(tierStartX + tierColW * (i + 1) - 8, y + rowH / 2);
        this.content.addChild(t);
      });

      y += rowH;
      rowIndex++;
    }

    y += 10;
    const scatterDef = SYMBOLS.find((s) => s.id === SCATTER_ID)!;
    const noteText = new Text({
      text: `${scatterDef.name} (Scatter) — does not take part in clusters, stays on the board through cascades, triggers Free Spins at 4+ on the board.`,
      style: { fontFamily: "Arial, sans-serif", fontSize: 13, fill: GOLD_BRIGHT, wordWrap: true, wordWrapWidth: contentW - 46, lineHeight: 18 },
    });
    noteText.position.set(36, y + 10);

    const noteH = noteText.height + 20;
    const noteCard = new Graphics();
    noteCard.roundRect(0, y, contentW, noteH, 8).fill({ color: GOLD, alpha: 0.12 });
    noteCard.roundRect(0, y, 4, noteH, 2).fill({ color: GOLD_BRIGHT, alpha: 0.85 });
    const keySwatch = new Graphics();
    keySwatch.roundRect(14, y + noteH / 2 - 8, 16, 16, 4).fill(scatterDef.color);
    keySwatch.roundRect(14, y + noteH / 2 - 8, 16, 16, 4).stroke({ width: 1, color: 0x000000, alpha: 0.45 });

    this.content.addChild(noteCard, keySwatch, noteText);
  }

  private renderHeatPage(contentW: number): void {
    this.addCards(
      [
        "Each spin starts at Heat ×1.",
        "Every winning cascade after the first raises Heat by 1.",
        "Each cluster's payout is multiplied by the current Heat.",
        `In the base game, the Heat cap is ×${HEAT_CAP_BASE}; it resets at the start of the next spin.`,
        `A cluster is ${CLUSTER_MIN_SIZE}+ matching symbols touching edge-to-edge (diagonals don't count).`,
      ],
      contentW,
    );
  }

  private renderFreeSpinsPage(contentW: number): void {
    this.addCards(
      [
        `Keys trigger the bonus: 4 → ${freeSpinsForKeyCount(4)} spins, 5 → ${freeSpinsForKeyCount(5)}, 6+ → ${freeSpinsForKeyCount(6)}.`,
        "Heat starts at ×1 and never resets between bonus spins, even if a spin pays nothing.",
        `Every winning cascade adds +1 to Heat, up to a cap of ×${HEAT_CAP_FREE_SPINS}.`,
        `${RETRIGGER_MIN_KEYS}+ keys during the bonus award ${RETRIGGER_BONUS_SPINS} more spins.`,
        `The bonus ends early if the total win reaches ${BONUS_WIN_CAP_MULTIPLIER}× the bet.`,
      ],
      contentW,
    );
  }

  private renderGameInfoPage(contentW: number): void {
    this.addCards(
      [
        `Theoretical RTP: ${(RTP_TOTAL * 100).toFixed(1)}% (base ${(RTP_BASE * 100).toFixed(1)}% + Free Spins ${(RTP_FREE_SPINS * 100).toFixed(1)}%).`,
        `Volatility: ${VOLATILITY}.`,
        `Base game hit frequency: ~${(BASE_HIT_FREQUENCY * 100).toFixed(0)}% of spins land a winning cluster.`,
        `Free Spins trigger frequency: roughly 1 in ${FREE_SPINS_TRIGGER_RATE} base-game spins.`,
        `Bonus win cap: ${BONUS_WIN_CAP_MULTIPLIER}× bet (highest observed in simulation: ${MAX_OBSERVED_WIN_MULTIPLIER}×).`,
      ],
      contentW,
    );
  }

  /** Each line sits on its own soft card with a gold accent bar and bullet dot, rather than a bare wrapped paragraph. */
  private addCards(lines: string[], wrapWidth: number): void {
    let y = 0;
    const padX = 18;
    const padY = 11;
    const textX = padX + 16;
    const textWrapWidth = wrapWidth - textX - padX;

    for (const line of lines) {
      const text = new Text({
        text: line,
        style: { fontFamily: "Arial, sans-serif", fontSize: 15.5, fill: INK, wordWrap: true, wordWrapWidth: textWrapWidth, lineHeight: 21 },
      });
      text.position.set(textX, y + padY);

      const cardH = text.height + padY * 2;
      const card = new Graphics();
      card.roundRect(0, y, wrapWidth, cardH, 10).fill({ color: 0xffffff, alpha: 0.045 });
      card.roundRect(0, y, 4, cardH, 2).fill({ color: GOLD_BRIGHT, alpha: 0.85 });
      card.circle(padX, y + cardH / 2, 3.5).fill({ color: GOLD_BRIGHT, alpha: 0.9 });

      this.content.addChild(card, text);
      y += cardH + 10;
    }
  }
}
