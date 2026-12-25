// Painters of surfaces (paint.ts): the ground: earth, grass, sand, rock, roads and foliage.
import { FIELD_SPAN, SIZE, fill, flecks, leaf, noise, shade, tiled, wash, type Painter } from "./brush";

/** soil and plaster: soft blotches, `spots` of the second colour and a fine grain */
const soil = (coarse: boolean, spots: boolean): Painter => (g, c, a, r) => {
  fill(g, c);
  flecks(g, r, 38, () => shade(c, (r() - 0.5) * (coarse ? 0.17 : 0.055)), coarse ? 5 : 3);
  if (spots) flecks(g, r, coarse ? 72 : 24, () => a, coarse ? 1.7 : 0.8);
  noise(g, r, c, 110, coarse ? 0.12 : 0.045);
};
const dirt = soil(true, true);

/** grass from above, or a side of earth with the grass hanging over it */
const turf = (side: boolean): Painter => (g, c, a, r) => {
  const green = side ? a : c;
  if (side) {
    dirt(g, c, shade(c, -0.2), r);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, 15);
    for (let x = 0; x < SIZE; x += 8) g.quadraticCurveTo(x + 4, 16 + r() * 10, x + 8, 15);
    g.lineTo(SIZE, 0);
    g.save();
    g.clip();
  }
  fill(g, side ? wash(g, green, 0.19, 0, 19) : green);
  const flowers = !side && a === "#f3dd55";
  for (let i = 0; i < (side ? 23 : 76); i++) {
    const x = r() * SIZE;
    const y = r() * (side ? 18 : SIZE) + 2;
    g.fillStyle = shade(side || flowers || r() < 0.6 ? green : a, (r() - 0.5) * 0.26);
    for (let k = -1; k <= 1; k++) leaf(g, x + k, y, k * 2 + 1, -3 - r() * 4, 1.5);
  }
  if (side) g.restore();
  if (flowers) flecks(g, r, 16, () => a, 2);
};

/** bands that bend across the tile, `step` apart */
const drifts = (step: number, grains: number): Painter => (g, c, a, r) => {
  fill(g, c);
  for (let y = 4; y < SIZE; y += step) {
    const bend = (r() - 0.5) * 12;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(18, y + bend, 46, y - bend, SIZE, y);
    g.lineTo(SIZE, y + 9);
    g.lineTo(0, y + 9);
    const band = g.createLinearGradient(0, y - 2, 0, y + 8);
    band.addColorStop(0, a);
    band.addColorStop(1, c);
    g.fillStyle = band;
    g.fill();
  }
  noise(g, r, c, grains, 0.08);
};

/** angular stones; `span`: how many cells the picture covers */
const rocks = (rock: boolean, span: number): Painter => (g, c, a, r) => {
  fill(g, rock ? c : shade(c, -0.14));
  for (let i = 0; i < (rock ? 24 : 98) * span * span; i++) {
    const x = r() * SIZE;
    const y = r() * SIZE;
    const w = (0.4 + r()) * (rock ? 7 : 4) / span;
    const h = w * (0.5 + r() * 0.5);
    const tone = shade(r() < 0.5 ? a : c, (r() - 0.5) * (rock ? 0.11 : 0.24));
    tiled(g, x, y, w, () => {
      g.fillStyle = wash(g, tone, rock ? 0.055 : 0.14, y - h, h * 2);
      g.beginPath();
      g.moveTo(x - w, y);
      g.lineTo(x - w * 0.35, y - h);
      g.lineTo(x + w * 0.7, y - h * 0.6);
      g.lineTo(x + w, y + h * 0.42);
      g.lineTo(x, y + h);
      g.lineTo(x - w * 0.9, y + h * 0.5);
      g.fill();
    });
  }
};

const cobble: Painter = (g, c, a, r) => {
  fill(g, shade(c, -0.23));
  for (let y = 0; y < SIZE; y += 16) {
    for (let x = 0; x < SIZE; x += 16) {
      const start = x + ((y / 16) % 2) * 8;
      const tone = shade(r() < 0.16 ? a : c, (r() - 0.5) * 0.15);
      const radius = 3 + r() * 5;
      g.fillStyle = wash(g, tone, 0.16, y, 16);
      for (let left = start; left + 16 > 0; left -= SIZE) {
        g.beginPath();
        g.roundRect(left + 0.65, y + 0.65, 14.7, 14.7, [radius, radius / 2, radius, radius]);
        g.fill();
      }
    }
  }
};

const road = (mark?: "line" | "zebra"): Painter => (g, c, a, r) => {
  fill(g, c);
  noise(g, r, c, 360, 0.12);
  g.fillStyle = wash(g, a, 0.055);
  if (mark === "zebra") {
    for (let x = 4; x < SIZE; x += 16) g.fillRect(x, 0, 8, SIZE);
  } else if (mark === "line") {
    for (const y of [4, 36]) {
      g.beginPath();
      g.roundRect(29, y, 6, 24, 0.8);
      g.fill();
    }
  }
};

const foliage = (straw: boolean): Painter => (g, c, a, r) => {
  fill(g, shade(c, -0.13));
  for (let i = 0; i < (straw ? 210 : 115); i++) {
    const x = r() * SIZE;
    const y = r() * SIZE;
    const dx = (r() - 0.5) * (straw ? 5 : 18);
    const dy = 6 + r() * (straw ? 16 : 7);
    const width = straw ? 1.4 : 4 + r() * 3;
    g.fillStyle = shade(r() < 0.5 ? c : a, (r() - 0.5) * 0.23);
    leaf(g, x, y, dx, dy, width);
    if (y + dy > SIZE) leaf(g, x, y - SIZE, dx, dy, width);
  }
};

export const groundPainters = {
  noise: soil(false, true),
  speckle: soil(true, true),
  dirt,
  plaster: soil(false, false),
  grass: turf(false),
  grassSide: turf(true),
  snow: drifts(14, 38),
  sand: drifts(14, 145),
  layers: drifts(8, 38),
  rockfield: rocks(true, FIELD_SPAN),
  stone: rocks(true, 1),
  gravel: rocks(false, 1),
  cobble,
  asphalt: road(),
  line: road("line"),
  zebra: road("zebra"),
  leaves: foliage(false),
  straw: foliage(true),
} satisfies Record<string, Painter>;
