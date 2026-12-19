import { Assets, Container, Graphics, Rectangle, Text, type Application, type Texture } from "pixi.js";
import { SYMBOLS, SCATTER_ID, type SymbolId } from "@/config/symbols";

/** Resolution the placeholder gem art is baked at; sprites are scaled down to fit a board cell. */
export const SYMBOL_TEXTURE_SIZE = 160;

/** Where real tile art is expected: public/assets/symbols/<SymbolId>.png, e.g. assets/symbols/ruby.png. */
const SYMBOL_SPRITE_URL = (id: SymbolId): string => `${import.meta.env.BASE_URL}assets/symbols/${id}.png`;

const HIGH_VALUE_IDS = new Set<SymbolId>(["emerald", "sapphire", "ruby"]);

/** Scatter keys get their own shape (diamond outline) so they read as "not a cluster gem" at a glance. */
function drawScatter(size: number, color: number): Graphics {
  const g = new Graphics();
  const pad = size * 0.14;
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - pad;

  const points = [cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy];
  g.poly(points).fill(color);
  g.poly(points).stroke({ width: size * 0.04, color: 0x7a5a12, alpha: 0.8 });

  g.circle(cx - size * 0.1, cy - size * 0.14, size * 0.16);
  g.fill({ color: 0xffffff, alpha: 0.35 });

  return g;
}

function drawGem(size: number, color: number, isHighValue: boolean): Graphics {
  const g = new Graphics();
  const pad = size * 0.12;
  const cx = size / 2;
  const cy = size / 2;

  if (isHighValue) {
    const r = size / 2 - pad;
    const points: number[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = -Math.PI / 2 + i * (Math.PI / 3);
      points.push(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
    }
    g.poly(points).fill(color);
    g.poly(points).stroke({ width: size * 0.025, color: 0x000000, alpha: 0.35 });
  } else {
    const w = size - pad * 2;
    g.roundRect(pad, pad, w, w, size * 0.22).fill(color);
    g.roundRect(pad, pad, w, w, size * 0.22).stroke({ width: size * 0.025, color: 0x000000, alpha: 0.35 });
  }

  // Soft top-left highlight for a bit of depth.
  g.circle(cx - size * 0.12, cy - size * 0.16, size * 0.18);
  g.fill({ color: 0xffffff, alpha: 0.22 });

  return g;
}

function bakePlaceholderTexture(app: Application, def: (typeof SYMBOLS)[number]): Texture {
  const size = SYMBOL_TEXTURE_SIZE;
  const container = new Container();
  const shape = def.id === SCATTER_ID ? drawScatter(size, def.color) : drawGem(size, def.color, HIGH_VALUE_IDS.has(def.id));
  container.addChild(shape);

  const label = new Text({
    text: def.label,
    style: {
      fontFamily: "Arial, sans-serif",
      fontSize: size * 0.26,
      fontWeight: "bold",
      fill: 0x1a1210,
      align: "center",
    },
  });
  label.anchor.set(0.5);
  label.position.set(size / 2, size / 2);
  container.addChild(label);

  // Pin the bake region to the full canvas — a hexagon's tight content
  // bounds are narrower than its square footprint and would otherwise
  // yield a non-square texture, throwing off width/height-based scaling.
  const texture = app.renderer.generateTexture({ target: container, frame: new Rectangle(0, 0, size, size) });
  container.destroy({ children: true });
  return texture;
}

/** Bakes one placeholder "gem" texture per symbol via Graphics → generateTexture, swap-in-ready for final art later. */
export function createSymbolTextures(app: Application): Record<SymbolId, Texture> {
  const textures = {} as Record<SymbolId, Texture>;
  for (const def of SYMBOLS) {
    textures[def.id] = bakePlaceholderTexture(app, def);
  }
  return textures;
}

/**
 * Loads real tile art from public/assets/symbols/<SymbolId>.png (e.g. assets/symbols/ruby.png).
 * Any symbol whose file is missing falls back to the procedural placeholder gem, so art can be
 * dropped in one tile at a time without breaking the board.
 */
export async function loadSymbolTextures(app: Application, onAssetLoaded?: () => void): Promise<Record<SymbolId, Texture>> {
  const textures = {} as Record<SymbolId, Texture>;

  await Promise.all(
    SYMBOLS.map(async (def) => {
      try {
        textures[def.id] = await Assets.load<Texture>(SYMBOL_SPRITE_URL(def.id));
      } catch {
        textures[def.id] = bakePlaceholderTexture(app, def);
      } finally {
        onAssetLoaded?.();
      }
    }),
  );

  return textures;
}
