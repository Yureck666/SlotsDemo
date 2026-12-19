import { Application } from "pixi.js";
import { Game } from "@/core/Game";
import { Preloader } from "@/render/Preloader";
import { sound } from "@/audio/SoundManager";

async function bootstrap(): Promise<void> {
  const container = document.getElementById("app");
  if (!container) throw new Error("#app container not found");

  // Best-effort: browsers only let audio actually start once there's been a user gesture, so this
  // eager call is silent unless the browser's autoplay heuristics allow it anyway. The listener
  // below catches the very first gesture anywhere on the page (not just the Spin button) so the
  // ambience loop starts as early as a real browser will permit it to.
  sound.unlock();
  window.addEventListener("pointerdown", () => sound.unlock(), { once: true, capture: true });
  window.addEventListener("keydown", () => sound.unlock(), { once: true, capture: true });

  const app = new Application();
  await app.init({
    background: 0x0b0708,
    resizeTo: window,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });

  container.appendChild(app.canvas);

  const preloader = new Preloader(app);
  app.stage.addChild(preloader);
  preloader.layout(window.innerWidth, window.innerHeight);

  const game = new Game(app);
  await game.init((fraction) => preloader.setProgress(fraction));

  // Everything below must run regardless of whether the preloader's fade-out below ever gets a
  // tick (its tween rides app.ticker, which browsers pause while the tab/pane is backgrounded) —
  // the game must be fully interactive the moment init() resolves, not whenever that cosmetic
  // fade happens to catch up.
  window.addEventListener("resize", () => {
    // Read window.innerWidth/Height directly — app.renderer's own resize (from
    // resizeTo) is deferred to the next animation frame, so sampling it here
    // would race and see stale dimensions.
    game.resize(window.innerWidth, window.innerHeight);
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      game.triggerSpin();
    }
  });

  if (import.meta.env.DEV) {
    (window as unknown as { __game: Game }).__game = game;
  }

  // Game.init() added its own content to the stage after the preloader — bring it back to the
  // front so the fade-out covers the finished scene instead of racing behind it. Fire-and-forget:
  // purely cosmetic, so it must never block the game from being interactive (see note above).
  app.stage.addChild(preloader);
  void preloader.hide();
}

void bootstrap();
