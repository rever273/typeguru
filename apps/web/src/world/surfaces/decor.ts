// Painters of surfaces (paint.ts): fabric, metal, joinery and pictures.
import { SIZE, bevel, fill, flat, shade, wash, type Painter } from "./brush";

const plain: Painter = (g, c) => {
  fill(g, wash(g, c, 0.045));
  bevel(g, 0.07);
};

const panel: Painter = (g, c, a) => {
  fill(g, wash(g, c, 0.08));
  g.fillStyle = wash(g, c, -0.1, 5, 54);
  g.fillRect(5, 5, 54, 54);
  g.strokeStyle = a;
  g.lineWidth = 2;
  g.strokeRect(5, 5, SIZE - 10, SIZE - 10);
  bevel(g, 0.08);
};

const fabric: Painter = (g, c, a) => {
  // Broad folds follow the warp. Keep the fine weave out of the relief map.
  for (let x = 0; x < SIZE; x += 8) {
    const colour = x % 16 ? a : c;
    const fold = g.createLinearGradient(x, 0, x + 8, 0);
    fold.addColorStop(0, shade(colour, -0.14));
    fold.addColorStop(0.32, shade(colour, 0.09));
    fold.addColorStop(0.8, colour);
    fold.addColorStop(1, shade(colour, -0.09));
    g.fillStyle = fold;
    g.fillRect(x, 0, 8, SIZE);
  }
  if (!flat) {
    for (let i = 0; i < SIZE; i += 2) {
      g.fillStyle = "rgba(80,53,34,0.07)";
      g.fillRect(0, i, SIZE, 0.5);
      g.fillStyle = "rgba(255,255,255,0.12)";
      g.fillRect(i, 0, 0.5, SIZE);
    }
  }
};

const rug: Painter = (g, c, a, r) => {
  // D199: an ornamental carpet: a dark field (c) with a light border and a stepped medallion (a), small diamonds in the corners
  fill(g, shade(c, -0.08));
  g.fillStyle = a;
  g.fillRect(3, 3, SIZE - 6, 4);
  g.fillRect(3, SIZE - 7, SIZE - 6, 4);
  g.fillRect(3, 3, 4, SIZE - 6);
  g.fillRect(SIZE - 7, 3, 4, SIZE - 6);
  g.fillStyle = c;
  g.fillRect(9, 9, SIZE - 18, SIZE - 18);
  const diamond = (cx: number, cy: number, rx: number, ry: number, colour: string) => {
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(cx, cy - ry);
    g.lineTo(cx + rx, cy);
    g.lineTo(cx, cy + ry);
    g.lineTo(cx - rx, cy);
    g.closePath();
    g.fill();
  };
  diamond(32, 32, 19, 21, a);
  diamond(32, 32, 14, 16, shade(c, -0.25));
  diamond(32, 32, 8, 9, a);
  diamond(32, 32, 3, 4, shade(c, 0.2));
  for (const [x, y] of [[15, 15], [49, 15], [15, 49], [49, 49]] as const) diamond(x, y, 4, 4, shade(a, -0.15));
  for (let x = 10; x < SIZE - 9; x += 6) {
    g.fillStyle = shade(c, -0.3);
    g.fillRect(x, 4.5, 3, 1);
    g.fillRect(x, SIZE - 5.5, 3, 1);
  }
  if (!flat) for (let i = 0; i < 260; i++) {
    g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
    g.fillRect(r() * SIZE, r() * SIZE, 1, 1);
  }
};

const painting: Painter = (g, c, a, r) => {
  // a small landscape: sky (c) over two rows of hills (a) with a sun; a painting's canvas shows the middle of the tile
  const sky = g.createLinearGradient(0, 10, 0, 34);
  sky.addColorStop(0, shade(c, 0.35));
  sky.addColorStop(0.55, c);
  sky.addColorStop(1, "#ffdda1");
  g.fillStyle = sky;
  g.fillRect(0, 0, SIZE, SIZE);
  g.fillStyle = shade(c, 0.75);
  g.beginPath();
  g.arc(40, 24, 4.5, 0, Math.PI * 2);
  g.fill();
  const hills = (base: number, amp: number, phase: number, colour: string) => {
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(0, SIZE);
    for (let x = 0; x <= SIZE; x += 2) g.lineTo(x, base - Math.sin(x / 9 + phase) * amp - Math.sin(x / 4.3 + phase * 2) * amp * 0.3);
    g.lineTo(SIZE, SIZE);
    g.fill();
  };
  hills(31, 3, 1.2, shade(a, 0.25));
  hills(35, 2.5, 3.1, a);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = shade(a, (r() - 0.5) * 0.4);
    g.fillRect(Math.floor(r() * SIZE), 38 + Math.floor(r() * (SIZE - 38)), 1, 1);
  }
};

const metal: Painter = (g, c, a) => {
  const sheen = g.createLinearGradient(0, 0, SIZE, 22);
  sheen.addColorStop(0, a);
  sheen.addColorStop(0.27, c);
  sheen.addColorStop(0.43, shade(c, 0.34));
  sheen.addColorStop(0.64, c);
  sheen.addColorStop(1, a);
  fill(g, sheen);
  bevel(g, 0.08);
};

const hull: Painter = (g, c, a) => {
  // spaceship plating: panels with seams, rivets and a glowing strip (a)
  fill(g, wash(g, c, 0.12));
  g.fillStyle = shade(c, -0.25);
  for (const v of [0, 31]) {
    g.fillRect(0, v, SIZE, 2);
    g.fillRect(v, 0, 2, SIZE);
  }
  g.fillStyle = shade(c, 0.25);
  for (const v of [2, 33]) {
    g.fillRect(0, v, SIZE, 1);
    g.fillRect(v, 0, 1, SIZE);
  }
  g.fillStyle = shade(c, -0.35);
  for (const x of [6, 26, 38, 58]) for (const y of [6, 26, 38, 58]) {
    g.beginPath();
    g.arc(x, y, 1.15, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = a;
  g.fillRect(10, 45, 16, 3);
  g.fillRect(42, 14, 3, 12);
};

const glass: Painter = (g, c, a, r, given) => {
  fill(g, wash(g, c, 0.17));
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.beginPath();
  g.moveTo(8, SIZE);
  g.lineTo(30, 0);
  g.lineTo(40, 0);
  g.lineTo(18, SIZE);
  g.fill();
  g.strokeStyle = shade(given ?? "#ffffff", 0);
  g.lineWidth = 2.5;
  g.strokeRect(2, 2, SIZE - 4, SIZE - 4);
};

const window: Painter = (g, c, a, r, given) => {
  fill(g, c);
  const glass = given ?? "#8fcbe6";
  for (const [x, y] of [[9, 9], [34, 9], [9, 34], [34, 34]] as const) {
    const grad = g.createLinearGradient(x, y, x + 21, y + 21);
    grad.addColorStop(0, shade(glass, -0.16));
    grad.addColorStop(0.18, shade(glass, 0.35));
    grad.addColorStop(0.46, shade(glass, 0.18));
    grad.addColorStop(0.47, glass);
    grad.addColorStop(1, shade(glass, -0.2));
    g.fillStyle = grad;
    g.fillRect(x, y, 21, 21);
  }
  g.fillStyle = shade(c, -0.25);
  g.fillRect(6, 56, 52, 3);
  bevel(g, 0.12);
};

const door: Painter = (g, c, a) => {
  fill(g, wash(g, c, 0.1));
  for (const y of [8, 34]) {
    g.fillStyle = wash(g, c, -0.16, y, 23);
    g.fillRect(10, y, 44, 23);
  }
  g.strokeStyle = shade(c, -0.25);
  g.lineWidth = 2;
  g.strokeRect(10, 8, 44, 22);
  g.strokeRect(10, 34, 44, 24);
  g.fillStyle = a;
  g.beginPath();
  g.arc(48, 34, 2.8, 0, Math.PI * 2);
  g.fill();
  bevel(g, 0.12);
};

const earth: Painter = (g, c, a) => {
  fill(g, c);
  // Simplified land masses in the globe's longitude/latitude coordinates.
  g.fillStyle = a;
  for (const outline of [
    "M1 13 L11 9 19 14 15 23 11 24 15 32 9 27 6 18 Z",
    "M14 30 L19 31 24 36 17 51 15 44 16 39 12 35 Z",
    "M20 8 L26 7 23 17 19 13 Z",
    "M29 22 L34 12 44 14 47 10 63 14 56 20 53 29 48 27 46 33 41 24 36 21 Z",
    "M30 23 L36 23 41 32 36 45 33 40 32 34 28 32 27 28 Z",
    "M51 38 L56 35 59 42 57 46 54 43 50 44 Z",
  ]) g.fill(new Path2D(outline));
  g.fillStyle = "#e2f3ed";
  g.fillRect(0, 0, SIZE, 5);
  g.fillRect(0, 56, SIZE, 8);
};

export const decorPainters = {
  plain,
  panel,
  fabric,
  rug,
  painting,
  metal,
  hull,
  glass,
  window,
  door,
  earth,
} satisfies Record<string, Painter>;
