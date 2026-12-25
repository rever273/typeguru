// What the painters of surfaces share: the 64x64 grid, colours, the seeded random and the brushes.

export const SIZE = 64;
/** a rock field's picture covers so many cells each way */
export const FIELD_SPAN = 4;
export type Ctx = CanvasRenderingContext2D;
export type Random = () => number;
/** draws a tile in the colour `c` with the second colour `a` (`given`: the same, undefined when the surface names none) */
export type Painter = (g: Ctx, c: string, a: string, r: Random, given?: string) => void;

export const rgb = (hex: string): [number, number, number] => {
  if (hex.startsWith("rgb(")) {
    const [r = 0, g = 0, b = 0] = hex.slice(4, -1).split(",").map(Number);
    return [r, g, b];
  }
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
/** lighter (amount > 0) or darker (< 0) */
export const shade = (hex: string, amount: number): string => {
  const [r, g, b] = rgb(hex).map((c) => Math.round(Math.max(0, Math.min(255, amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)))));
  return `rgb(${r},${g},${b})`;
};

export const rngOf = (key: string): (() => number) => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** while the relief of a surface is drawn: no bevel (see bumpTexture) */
export let flat = false;
export function withoutBevel(paint: () => void): void {
  flat = true;
  try {
    paint();
  } finally {
    flat = false;
  }
}
/** a soft raised edge: the toy look of a block */
export function bevel(g: Ctx, strength = 0.12): void {
  if (flat) return;
  g.fillStyle = `rgba(255,255,255,${strength})`;
  g.fillRect(0, 0, SIZE, 2);
  g.fillRect(0, 0, 2, SIZE);
  g.fillStyle = `rgba(0,0,0,${strength * 1.4})`;
  g.fillRect(0, SIZE - 2, SIZE, 2);
  g.fillRect(SIZE - 2, 0, 2, SIZE);
}
export function wash(g: Ctx, c: string, strength: number, y = 0, height = SIZE): CanvasGradient {
  const grad = g.createLinearGradient(0, y, 0, y + height);
  grad.addColorStop(0, shade(c, strength));
  grad.addColorStop(0.38, c);
  grad.addColorStop(1, shade(c, -strength));
  return grad;
}

/** Repeat a motif crossing a tile boundary, including the diagonally opposite corner. */
export function tiled(g: Ctx, x: number, y: number, radius: number, draw: () => void): void {
  draw();
  const dx = x < radius ? SIZE : x + radius > SIZE ? -SIZE : 0;
  const dy = y < radius ? SIZE : y + radius > SIZE ? -SIZE : 0;
  if (!dx && !dy) return;
  g.save();
  g.translate(dx, 0);
  if (dx) draw();
  g.translate(0, dy);
  if (dy) draw();
  if (dx && dy) {
    g.translate(-dx, 0);
    draw();
  }
  g.restore();
}

export function flecks(g: Ctx, r: () => number, count: number, colour: () => string, scale: number): void {
  for (let i = 0; i < count; i++) {
    const w = (0.4 + r()) * scale;
    g.fillStyle = colour();
    const x = r() * SIZE;
    const y = r() * SIZE;
    const tilt = r() - 0.5;
    tiled(g, x, y, w, () => {
      g.beginPath();
      g.ellipse(x, y, w, w * 0.55, tilt, 0, Math.PI * 2);
      g.fill();
    });
  }
}

export function noise(g: Ctx, r: () => number, c: string, n: number, amount: number): void {
  flecks(g, r, n, () => shade(c, (r() - 0.5) * 2 * amount), 1.1);
}

export const fill = (g: Ctx, c: string | CanvasGradient) => {
  g.fillStyle = c;
  g.fillRect(0, 0, SIZE, SIZE);
};
/** Two curved strokes meet at a tip. Also used for narrow blades and straw. */
export function leaf(g: Ctx, x: number, y: number, dx: number, dy: number, width: number): void {
  g.beginPath();
  g.moveTo(x, y);
  g.quadraticCurveTo(x + dx / 2 - width, y + dy * 0.35, x + dx, y + dy);
  g.quadraticCurveTo(x + dx / 2 + width, y + dy * 0.65, x, y);
  g.fill();
}
