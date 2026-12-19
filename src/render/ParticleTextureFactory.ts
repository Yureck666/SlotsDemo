import { Assets, FillGradient, Graphics, Rectangle, type Application, type Texture } from "pixi.js";

/** Where a hand-made glow sprite is expected: public/assets/fx/particle-glow.png — a soft white circle, blurred at the edge. */
const PARTICLE_GLOW_URL = `${import.meta.env.BASE_URL}assets/fx/particle-glow.png`;

/** Size the procedural fallback glow dot is baked at. */
const GLOW_TEXTURE_SIZE = 128;

/** Bakes a soft white circle — solid at the centre, fading to fully transparent at the edge — via a radial gradient fill. */
function bakeSoftCircleTexture(app: Application): Texture {
  const size = GLOW_TEXTURE_SIZE;
  const r = size / 2;

  const gradient = new FillGradient({
    type: "radial",
    center: { x: 0.5, y: 0.5 },
    innerRadius: 0,
    outerCenter: { x: 0.5, y: 0.5 },
    outerRadius: 0.5,
    colorStops: [
      { offset: 0, color: "rgba(255,255,255,1)" },
      { offset: 0.4, color: "rgba(255,255,255,0.85)" },
      { offset: 1, color: "rgba(255,255,255,0)" },
    ],
    textureSpace: "local",
  });

  const g = new Graphics();
  g.circle(r, r, r).fill(gradient);

  const texture = app.renderer.generateTexture({ target: g, frame: new Rectangle(0, 0, size, size) });
  g.destroy();
  return texture;
}

/**
 * Loads the shared soft-edged glow dot used for every shatter/spark particle
 * (both the inner core and the outer glow are this same texture, just sized
 * and tinted differently). Drop a PNG at public/assets/fx/particle-glow.png
 * to swap in real art — it should be a soft white circle with a blurred,
 * fading-to-transparent edge; anything else falls back to a procedurally
 * baked radial-gradient circle.
 */
export async function loadParticleGlowTexture(app: Application, onAssetLoaded?: () => void): Promise<Texture> {
  try {
    return await Assets.load<Texture>(PARTICLE_GLOW_URL);
  } catch {
    return bakeSoftCircleTexture(app);
  } finally {
    onAssetLoaded?.();
  }
}
