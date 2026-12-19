import { Application, Container, Graphics, Sprite, TilingSprite } from "pixi.js";
import { GameState } from "@/state/GameState";
import { loadSymbolTextures } from "@/render/SymbolTextureFactory";
import { loadParticleGlowTexture } from "@/render/ParticleTextureFactory";
import { loadUiTextures, UI_TEXTURE_ASSET_COUNT } from "@/render/UiTextureFactory";
import { BoardView, getAnimTiming, type AnimTiming } from "@/render/BoardView";
import { HeatGauge } from "@/render/HeatGauge";
import { SpinPanel } from "@/render/SpinPanel";
import { BetPanel } from "@/render/BetPanel";
import { PetalPanel } from "@/render/PetalPanel";
import { IconBar } from "@/render/IconBar";
import { TestMenu } from "@/render/TestMenu";
import { FreeSpinsBadge } from "@/render/FreeSpinsBadge";
import { Paytable } from "@/render/Paytable";
import { FreeSpinsIntroScreen, FreeSpinsOutroScreen } from "@/render/FreeSpinsScreens";
import { BigWinOverlay } from "@/render/BigWinOverlay";
import { InnerGlow } from "@/render/InnerGlow";
import { sound } from "@/audio/SoundManager";
import {
  simulateSpin,
  simulateForcedSpin,
  simulateFreeSpinRound,
  simulateForcedBonusSpin,
  simulateForcedMaxHeatSpin,
  createIdleGrid,
  type SpinResult,
} from "@/engine/spinEngine";
import { countSymbol } from "@/engine/grid";
import { SCATTER_ID, SYMBOLS } from "@/config/symbols";
import { GRID_COLS, GRID_ROWS, HEAT_CAP_BASE } from "@/config/board";
import { HEAT_CAP_FREE_SPINS, RETRIGGER_MIN_KEYS, RETRIGGER_BONUS_SPINS, BONUS_WIN_CAP_MULTIPLIER, freeSpinsForKeyCount } from "@/config/bonus";
import { bigWinTierFor } from "@/config/bigWin";
import { tween } from "@/render/Tween";
import { fitDesign } from "@/layout/responsive";
import {
  BALANCE_PANEL_POS,
  BET_PANEL_POS,
  BOARD_WINDOW,
  FREE_SPINS_BANNER,
  GLOW_AREA,
  HEAT_WINDOW,
  INFO_BTN,
  LAST_WIN_PANEL_POS,
  MAIN_PANEL,
  PETAL_PILL_WIDE,
  TURBO_BTN,
} from "@/layout/designLayout";

/** Fixed screen-edge padding for the TestMenu's corner toggle — the only piece that stays screen-anchored outside the scaled design. */
const CORNER_PAD = 16;

/** Pause between Autoplay's own spins — just long enough to read the last result before the next one starts. Deliberately the same in Turbo: Turbo only speeds up each spin's own animation, not Autoplay's between-spin pacing. */
const AUTOPLAY_GAP_MS = 500;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Glues engine, state and render layers together and owns the resize/input loop. */
export class Game {
  private readonly app: Application;
  private readonly state = new GameState();
  /** Everything laid out exactly per the Figma design, scaled/letterboxed as one unit — see fitDesign. Positions are set once in init() and never recomputed on resize. */
  private readonly designRoot = new Container();
  private board!: BoardView;
  private heatGauge!: HeatGauge;
  private spinPanel!: SpinPanel;
  private betPanel!: BetPanel;
  private balancePanel!: PetalPanel;
  private winPanel!: PetalPanel;
  private iconBar!: IconBar;
  private testMenu!: TestMenu;
  private paytable!: Paytable;
  private freeSpinsIntro!: FreeSpinsIntroScreen;
  private freeSpinsOutro!: FreeSpinsOutroScreen;
  private bigWinOverlay!: BigWinOverlay;
  private freeSpinsBadge!: FreeSpinsBadge;
  /** Pulsing suspense/ambient glow over GLOW_AREA (heat gauge + board together) — see render/InnerGlow. */
  private innerGlow!: InnerGlow;
  /** Fullscreen tiled backdrop (repeat, darkened ~30%), sized to the real viewport — deliberately outside designRoot so letterbox bars never show through it. */
  private background: TilingSprite | null = null;
  /**
   * Fullscreen warm tint, additive-blended over the whole scene (background + board + UI) while
   * Free Spins is active — fades in/out with the bonus and brightens as Heat climbs the uncapped
   * Free Spins ladder, via ambienceAlphaForHeat/syncHud. Sits above designRoot but below every
   * modal overlay (intro/outro/paytable/big win), which all draw their own opaque backdrop anyway.
   */
  private readonly freeSpinsAmbience = new Graphics();
  /** True while setFreeSpinsAmbience's enter/exit fade is running — syncHud defers to it instead of fighting over `.alpha`. */
  private ambienceTransitioning = false;

  constructor(app: Application) {
    this.app = app;
  }

  /** `onProgress`, if given, is called with a 0..1 fraction as each individual asset resolves — drives Preloader's progress bar. */
  async init(onProgress?: (fraction: number) => void): Promise<void> {
    const FONT_ASSET_COUNT = 1;
    const GLOW_ASSET_COUNT = 1;
    const totalAssets = SYMBOLS.length + GLOW_ASSET_COUNT + UI_TEXTURE_ASSET_COUNT + FONT_ASSET_COUNT;
    let loadedAssets = 0;
    const bump = (): void => {
      loadedAssets += 1;
      onProgress?.(loadedAssets / totalAssets);
    };

    const [textures, glowTexture, ui] = await Promise.all([
      loadSymbolTextures(this.app, bump),
      loadParticleGlowTexture(this.app, bump),
      loadUiTextures(bump),
      document.fonts.load('400 50px "Lilita One"').then(() => bump()),
    ]);

    if (ui.background) {
      ui.background.source.addressMode = "repeat";
      this.background = new TilingSprite({ texture: ui.background, width: 1, height: 1 });
      // Multiplicative tint — brightness down to 60% (0.6 × 255 ≈ 0x99) without an extra overlay node.
      this.background.tint = 0x999999;
      // Each tile covers 1/4 the area of the previous pass (4× smaller/denser repeat).
      this.background.tileScale.set(0.5);
      this.app.stage.addChild(this.background);
    }

    this.app.stage.addChild(this.designRoot);

    this.freeSpinsAmbience.blendMode = "add";
    this.freeSpinsAmbience.eventMode = "none";
    this.freeSpinsAmbience.alpha = 0;
    this.app.stage.addChild(this.freeSpinsAmbience);

    if (ui.boardFrame) {
      const consoleFrame = new Sprite(ui.boardFrame);
      consoleFrame.width = MAIN_PANEL.w;
      consoleFrame.height = MAIN_PANEL.h;
      consoleFrame.position.set(MAIN_PANEL.x, MAIN_PANEL.y);
      this.designRoot.addChild(consoleFrame);
    }

    this.board = new BoardView(this.app, textures, glowTexture, ui.cellBg);
    const cellSize = Math.floor(Math.min(BOARD_WINDOW.w / GRID_COLS, BOARD_WINDOW.h / GRID_ROWS));
    this.board.layout(cellSize);
    this.board.position.set(
      BOARD_WINDOW.x + (BOARD_WINDOW.w - this.board.boardWidth) / 2,
      BOARD_WINDOW.y + (BOARD_WINDOW.h - this.board.boardHeight) / 2,
    );

    this.innerGlow = new InnerGlow(this.app, GLOW_AREA, ui.glowArea);
    this.board.onAnticipationGlow = (active) => this.innerGlow.setAnticipationActive(active);

    this.heatGauge = new HeatGauge(this.app, glowTexture, { segments: ui.heatSegments, continuous: ui.heatContinuous });
    this.heatGauge.layout(HEAT_WINDOW.h);
    this.heatGauge.position.set(HEAT_WINDOW.x, HEAT_WINDOW.y);

    this.spinPanel = new SpinPanel(
      {
        onSpin: () => this.handleSpinClick(),
        onTurboToggle: () => this.state.toggleTurbo(),
        onAutoplayStart: () => this.startAutoplay(),
        onAutoplayStop: () => this.stopAutoplay(),
      },
      { spin: ui.buttons.spin, turbo: ui.buttons.turbo, turboActive: ui.buttons.turboActive },
    );
    this.spinPanel.position.set(TURBO_BTN.x, TURBO_BTN.y);

    this.betPanel = new BetPanel(
      { onBetDecrease: () => this.state.decreaseBet(), onBetIncrease: () => this.state.increaseBet() },
      { betMinus: ui.buttons.betMinus, betPlus: ui.buttons.betPlus, panelBg: ui.panelBg, valuePill: ui.valuePillBet },
    );
    this.betPanel.position.set(BET_PANEL_POS.x, BET_PANEL_POS.y);

    this.balancePanel = new PetalPanel("BALANCE", PETAL_PILL_WIDE, { bg: ui.panelBg, pill: ui.valuePill });
    this.balancePanel.position.set(BALANCE_PANEL_POS.x, BALANCE_PANEL_POS.y);

    this.winPanel = new PetalPanel("LAST WIN", PETAL_PILL_WIDE, { bg: ui.panelBg, pill: ui.valuePill }, true);
    this.winPanel.position.set(LAST_WIN_PANEL_POS.x, LAST_WIN_PANEL_POS.y);

    this.iconBar = new IconBar(
      {
        onInfo: () => this.openPaytable(),
        onSoundToggle: () => this.toggleSound(),
      },
      { info: ui.buttons.info, sound: ui.buttons.sound, soundMuted: ui.buttons.soundMuted },
    );
    this.iconBar.position.set(INFO_BTN.x, INFO_BTN.y);

    this.freeSpinsBadge = new FreeSpinsBadge({ banner: ui.freeSpinsBanner });
    this.freeSpinsBadge.position.set(FREE_SPINS_BANNER.x, FREE_SPINS_BANNER.y);

    this.designRoot.addChild(this.board, this.heatGauge);
    // Above the console frame/board/heat gauge, but below every panel/button/badge — GLOW_AREA
    // overlaps the Free Spins banner (where the remaining-spins count is drawn), and that count
    // needs to stay readable through the glow rather than getting dimmed/covered by it.
    this.innerGlow.attachTo(this.designRoot);
    this.designRoot.addChild(this.spinPanel, this.betPanel, this.balancePanel, this.winPanel, this.iconBar, this.freeSpinsBadge);

    this.testMenu = new TestMenu({
      onForceWinTest: () => this.handleForceWinTest(),
      onForceBonusTest: () => this.handleForceBonusTest(),
      onForceMaxHeatTest: () => this.handleForceMaxHeatTest(),
    });

    this.paytable = new Paytable();
    this.paytable.setOnCloseRequested(() => {
      this.state.modalOpen = false;
      this.state.notify();
    });
    this.freeSpinsIntro = new FreeSpinsIntroScreen();
    this.freeSpinsOutro = new FreeSpinsOutroScreen();
    this.bigWinOverlay = new BigWinOverlay(this.app);

    // Screen-anchored overlays, deliberately outside designRoot: they already position themselves
    // against the real viewport (layout(width, height)) and would be double-transformed — scaled
    // down and offset — if nested under the letterboxed design container.
    this.app.stage.addChild(this.testMenu, this.paytable, this.freeSpinsIntro, this.freeSpinsOutro, this.bigWinOverlay);

    this.board.showGridInstant(createIdleGrid());

    this.state.onChange(() => this.syncHud());
    this.syncHud();

    this.resize(this.app.renderer.width, this.app.renderer.height);
  }

  resize(width: number, height: number): void {
    const fit = fitDesign(width, height);
    this.designRoot.scale.set(fit.scale);
    this.designRoot.position.set(fit.x, fit.y);

    if (this.background) {
      this.background.width = width;
      this.background.height = height;
    }

    this.testMenu.position.set(CORNER_PAD, CORNER_PAD);

    this.freeSpinsAmbience.clear();
    this.freeSpinsAmbience.rect(0, 0, width, height).fill(0xff6a2e);

    this.paytable.layout(width, height);
    this.freeSpinsIntro.layout(width, height);
    this.freeSpinsOutro.layout(width, height);
    this.bigWinOverlay.layout(width, height);
  }

  /** 0..1 share of the way up the uncapped Free Spins Heat ladder — shared by the visual ambience tint and the audio ambience intensity. */
  private heatFraction(): number {
    return Math.min(1, Math.max(0, (this.state.heat - 1) / (HEAT_CAP_FREE_SPINS - 1)));
  }

  /** How bright the Free Spins ambience sits at the current Heat — climbs as Heat rises up the uncapped ×50 ladder. */
  private ambienceAlphaForHeat(): number {
    return 0.05 + 0.2 * this.heatFraction();
  }

  /** Fades the Free Spins ambience in/out — called alongside the mode switch in runFreeSpinsSession. */
  private async setFreeSpinsAmbience(active: boolean): Promise<void> {
    this.ambienceTransitioning = true;
    const from = this.freeSpinsAmbience.alpha;
    const to = active ? this.ambienceAlphaForHeat() : 0;
    await tween(this.app, 450, (t) => {
      this.freeSpinsAmbience.alpha = from + (to - from) * t;
    });
    this.ambienceTransitioning = false;
  }

  private syncHud(): void {
    this.balancePanel.setValue(this.state.balance.toFixed(2));
    this.betPanel.setBet(this.state.bet);
    this.winPanel.setValue(this.state.lastWin.toFixed(2));
    // Spin locks itself (pressed + darkened, held) for the whole `spinning` window via
    // setSpinning — setSpinEnabled only needs to arbitrate the remaining, non-spinning cases
    // (insufficient balance, a modal open), since setBusy already blocks it during a round.
    this.spinPanel.setSpinning(this.state.spinning);
    this.betPanel.setBetControlsEnabled(!this.state.spinning && !this.state.modalOpen && !this.state.autoplay);
    this.spinPanel.setTurboActive(this.state.turbo);
    this.spinPanel.setSpinEnabled(!this.state.spinning && !this.state.modalOpen && this.state.balance >= this.state.bet);
    this.spinPanel.setAutoplayActive(this.state.autoplay);
    this.testMenu.setTestEnabled(!this.state.spinning && !this.state.modalOpen && !this.state.autoplay && this.state.balance >= this.state.bet);

    this.heatGauge.setMax(this.state.mode === "freeSpins" ? HEAT_CAP_FREE_SPINS : HEAT_CAP_BASE);
    this.heatGauge.setHeat(this.state.heat);

    if (this.state.mode === "freeSpins" && !this.ambienceTransitioning) {
      this.freeSpinsAmbience.alpha = this.ambienceAlphaForHeat();
    }
    sound.setAmbienceIntensity(this.state.mode === "freeSpins" ? this.heatFraction() : 0);

    this.iconBar.setMuted(this.state.muted);
    this.iconBar.setEnabled(!this.state.spinning && !this.state.modalOpen);

    if (this.state.mode === "freeSpins") this.freeSpinsBadge.show(this.state.freeSpinsRemaining);
    else this.freeSpinsBadge.hide();
  }

  triggerSpin(): void {
    this.handleSpinClick();
  }

  /** While a round is already resolving (or Autoplay owns the Spin button), this is a no-op — no more skip-on-repress. */
  private handleSpinClick(): void {
    if (this.state.spinning || this.state.autoplay) return;
    void this.runBaseSpin(simulateSpin);
  }

  /** Spin held past SpinPanel's hold threshold — starts the Autoplay loop, which keeps spinning on its own until stopAutoplay or a stop condition fires. */
  private startAutoplay(): void {
    if (this.state.autoplay || this.state.spinning) return;
    void this.runAutoplay();
  }

  /** A tap on Spin while Autoplay is running — SpinPanel's own gesture handling is what routes a tap here instead of to onSpin. */
  private stopAutoplay(): void {
    this.state.autoplay = false;
    this.state.notify();
  }

  private async runAutoplay(): Promise<void> {
    this.state.autoplay = true;
    this.state.notify();

    while (this.state.autoplay) {
      if (this.state.balance < this.state.bet) break;
      const keepGoing = await this.runBaseSpin(simulateSpin);
      if (!keepGoing || !this.state.autoplay) break;
      await delay(AUTOPLAY_GAP_MS);
    }

    this.state.autoplay = false;
    this.state.notify();
  }

  /** Dev/QA helper: forces a spin that's guaranteed to land a winning cluster, to exercise cascade/payout flow on demand. */
  private handleForceWinTest(): void {
    if (this.state.spinning) return;
    void this.runBaseSpin(simulateForcedSpin);
  }

  /** Dev/QA helper: forces a spin that's guaranteed to land 4 scatter keys, to exercise the Free Spins flow on demand. */
  private handleForceBonusTest(): void {
    if (this.state.spinning) return;
    void this.runBaseSpin(simulateForcedBonusSpin);
  }

  /** Dev/QA helper: forces a spin that wins on every cascade until Heat hits its max, to exercise max-Heat payouts on demand. */
  private handleForceMaxHeatTest(): void {
    if (this.state.spinning) return;
    void this.runBaseSpin(simulateForcedMaxHeatSpin);
  }

  private openPaytable(): void {
    if (this.state.spinning || this.state.modalOpen) return;
    this.state.modalOpen = true;
    this.state.notify();
    this.paytable.open();
  }

  private toggleSound(): void {
    this.state.toggleMuted();
    sound.setMuted(this.state.muted);
  }

  /** Plays one spin's animation (initial fill + every cascade), updating Heat/win/sound as it goes. Shared by base spins and Free Spins rounds. */
  private async playSpinAnimation(result: SpinResult, timing: AnimTiming, startHeat: number, heatCap: number): Promise<void> {
    this.state.heat = startHeat;
    this.state.notify();

    await this.board.playInitialFill(result.initialGrid, timing);

    let lastHeat = startHeat;
    let spinWin = 0;
    for (const cascade of result.cascades) {
      if (cascade.heatLevel > lastHeat) {
        sound.playHeatLevelUp();
        const isMax = cascade.heatLevel >= heatCap;
        this.heatGauge.celebrateLevelUp(isMax);
        this.innerGlow.triggerHeatBoost(isMax);
        this.board.flashHeatBoost(isMax);
      }
      lastHeat = cascade.heatLevel;

      this.state.heat = cascade.heatLevel;
      this.state.notify();

      await this.board.playCascade(cascade, timing);

      const stepWin = cascade.stepPayout * result.bet;
      if (stepWin > 0) {
        spinWin += stepWin;
        this.state.lastWin = spinWin;
        this.state.notify();
      }
    }
  }

  /**
   * Plays one base-game round. Returns whether Autoplay (if it's the one driving this spin) should
   * keep going afterwards — false once a Big Win or a Free Spins trigger has just played out, so the
   * loop hands control back rather than steamrolling straight into the next spin after either.
   */
  private async runBaseSpin(simulate: (bet: number) => SpinResult): Promise<boolean> {
    if (this.state.spinning) return true;
    if (this.state.balance < this.state.bet) return false;

    sound.unlock();

    const bet = this.state.bet;
    this.state.balance -= bet;
    this.state.spinning = true;
    this.state.notify();

    const result = simulate(bet);
    const timing = getAnimTiming(this.state.turbo);
    await this.playSpinAnimation(result, timing, 1, HEAT_CAP_BASE);

    this.state.balance += result.totalWin;
    this.state.notify();

    let keepAutoplaying = true;

    const bigTier = bigWinTierFor(result.totalMultiplier);
    if (bigTier) {
      this.state.modalOpen = true;
      this.state.notify();
      sound.playBigWin(bigTier);
      await this.bigWinOverlay.play(bigTier, result.totalWin);
      this.state.modalOpen = false;
      this.state.notify();
      keepAutoplaying = false;
    }

    const keyCount = countSymbol(result.finalGrid, SCATTER_ID);
    const spinsAwarded = freeSpinsForKeyCount(keyCount);
    if (spinsAwarded > 0) {
      // A held beat on the keys themselves — bigger, brighter, all together — bridges the gap
      // between the reels settling and the intro screen's backdrop taking over the view.
      await this.board.celebrateKeys(result.finalGrid, this.state.turbo ? 650 : 1300);
      await this.runFreeSpinsSession(bet, spinsAwarded, keyCount);
      keepAutoplaying = false;
    }

    this.state.spinning = false;
    this.state.notify();
    return keepAutoplaying;
  }

  /** Runs the whole Free Spins bonus: intro screen → spins with carrying Heat (+retrigger) → outro screen. */
  private async runFreeSpinsSession(bet: number, initialSpins: number, keyCount: number): Promise<void> {
    this.state.mode = "freeSpins";
    this.state.freeSpinsRemaining = initialSpins;
    this.state.freeSpinsTotalWin = 0;
    this.state.freeSpinsMaxHeat = 1;
    this.state.heat = 1;
    this.state.modalOpen = true;
    this.state.notify();

    sound.playFreeSpinsFanfare();
    void this.setFreeSpinsAmbience(true);
    this.innerGlow.setFreeSpinsActive(true);
    await this.freeSpinsIntro.show(keyCount, initialSpins);

    this.state.modalOpen = false;
    this.state.notify();

    let heat = 1;
    while (this.state.freeSpinsRemaining > 0) {
      this.state.freeSpinsRemaining -= 1;
      this.state.notify();

      const result = simulateFreeSpinRound(bet, heat);
      const timing = getAnimTiming(this.state.turbo);
      await this.playSpinAnimation(result, timing, heat, HEAT_CAP_FREE_SPINS);
      heat = result.endHeat;

      this.state.freeSpinsMaxHeat = Math.max(this.state.freeSpinsMaxHeat, result.maxHeatReached);
      this.state.freeSpinsTotalWin += result.totalWin;
      this.state.balance += result.totalWin;
      this.state.notify();

      const keysThisRound = countSymbol(result.finalGrid, SCATTER_ID);
      if (keysThisRound >= RETRIGGER_MIN_KEYS) {
        this.state.freeSpinsRemaining += RETRIGGER_BONUS_SPINS;
        sound.playRetrigger();
        this.state.notify();
      }

      if (this.state.freeSpinsTotalWin >= BONUS_WIN_CAP_MULTIPLIER * bet) break;
    }

    this.state.mode = "base";
    this.state.heat = 1;
    this.state.modalOpen = true;
    this.state.notify();

    sound.playFreeSpinsOutro();
    void this.setFreeSpinsAmbience(false);
    this.innerGlow.setFreeSpinsActive(false);
    await this.freeSpinsOutro.show(this.state.freeSpinsTotalWin, this.state.freeSpinsMaxHeat);

    this.state.modalOpen = false;
    this.state.notify();
  }
}
