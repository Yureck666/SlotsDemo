import { BET_LEVELS, DEFAULT_BET_INDEX, STARTING_BALANCE } from "@/config/economy";

type Listener = () => void;

/** Central mutable game state. Components subscribe to `onChange` and re-read whatever fields they need. */
export type GameMode = "base" | "freeSpins";

export class GameState {
  balance = STARTING_BALANCE;
  betIndex = DEFAULT_BET_INDEX;
  heat = 1;
  spinning = false;
  turbo = false;
  lastWin = 0;

  mode: GameMode = "base";
  freeSpinsRemaining = 0;
  freeSpinsTotalWin = 0;
  freeSpinsMaxHeat = 1;

  /** True while the hold-to-start Autoplay loop is running (see Game.startAutoplay) — keeps spinning base-game rounds on its own until stopped or a stop condition fires. */
  autoplay = false;

  muted = false;
  /** True while a blocking overlay (Paytable, Free Spins intro/outro, Big Win) is up — keeps the HUD locked. */
  modalOpen = false;

  private listeners = new Set<Listener>();

  get bet(): number {
    return BET_LEVELS[this.betIndex];
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(): void {
    for (const fn of this.listeners) fn();
  }

  canDecreaseBet(): boolean {
    return this.betIndex > 0;
  }

  canIncreaseBet(): boolean {
    return this.betIndex < BET_LEVELS.length - 1;
  }

  decreaseBet(): void {
    if (this.spinning || !this.canDecreaseBet()) return;
    this.betIndex -= 1;
    this.notify();
  }

  increaseBet(): void {
    if (this.spinning || !this.canIncreaseBet()) return;
    this.betIndex += 1;
    this.notify();
  }

  toggleTurbo(): void {
    this.turbo = !this.turbo;
    this.notify();
  }

  toggleMuted(): void {
    this.muted = !this.muted;
    this.notify();
  }
}
